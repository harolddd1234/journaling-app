import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/schema'
import {
  changedFields,
  contentOf,
  deleteReadingNote,
  getReadingNote,
  getReadingNotes,
  normalizeContent,
  saveReadingNote,
  type ReadingNoteContent,
} from '@/db/readingNotes'
import { registerSaveBusyCheck } from '@/db/cloudRecovery'
import { ScoreInput } from '@/components/ScoreInput'
import { addDays, todayStr } from '@/lib/date'
import { newId } from '@/lib/id'
import { applyProgress, PROGRESS_DONE, PROGRESS_OPTIONS, PROGRESS_START, usedGenres } from '@/lib/readingNotes'

// 読書メモの入力画面 (spec ◎読書メモ). Autosaves like the daily page: 1.5 s
// after the last change, not while an IME composition is open, and at once
// when leaving or when the app goes to the background. The first save adds
// the row; later ones write only what differs from the base (what this screen
// last knew was stored), so opening a note without changing it never touches
// updatedAt.
const AUTOSAVE_DELAY_MS = 1500

interface Form {
  title: string
  author: string
  genre: string
  progress: number
  finishedDate: string | undefined
  summary: string
  highlights: string
  note: string
}

const EMPTY_FORM: Form = {
  title: '',
  author: '',
  genre: '',
  progress: PROGRESS_START,
  finishedDate: undefined,
  summary: '',
  highlights: '',
  note: '',
}

function toContent(f: Form): ReadingNoteContent {
  return { ...f }
}

function formOf(c: ReadingNoteContent): Form {
  return {
    title: c.title,
    author: c.author ?? '',
    genre: c.genre ?? '',
    progress: c.progress,
    finishedDate: c.finishedDate,
    summary: c.summary ?? '',
    highlights: c.highlights ?? '',
    note: c.note ?? '',
  }
}

function dateLabel(date: string, today: string): string {
  const [, m, d] = date.split('-').map(Number)
  const suffix = date === today ? '（今日）' : date === addDays(today, -1) ? '（昨日）' : ''
  const y = date.slice(0, 4) === today.slice(0, 4) ? '' : `${date.slice(0, 4)}年`
  return `${y}${m}月${d}日${suffix}`
}

type Status = 'idle' | 'pending' | 'saved'

interface ReadingNoteEditPageProps {
  /** null = a new note. */
  noteId: string | null
  onBack: () => void
}

export function ReadingNoteEditPage({ noteId, onBack }: ReadingNoteEditPageProps) {
  const [id, setId] = useState(() => noteId ?? newId('r'))
  const [form, setForm] = useState<Form>(EMPTY_FORM)
  const [loaded, setLoaded] = useState(noteId === null)
  const [missing, setMissing] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const [remoteDeleted, setRemoteDeleted] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const formRef = useRef<Form>(EMPTY_FORM)
  // What this screen last knew was stored; null until the row exists.
  const baseRef = useRef<ReadingNoteContent | null>(null)
  const createdRef = useRef(noteId !== null)
  // The row has been seen in the DB (so its disappearance means a delete).
  const seenRef = useRef(false)
  // The finished date before stepping below 100%, restored on the way back.
  const rememberedFinishRef = useRef<string | undefined>(undefined)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlightRef = useRef(0)
  const composingRef = useRef(false)
  const stoppedRef = useRef(false)

  const allNotes = useLiveQuery(() => getReadingNotes(), [])
  const genres = allNotes ? usedGenres(allNotes) : []
  const exists = useLiveQuery(() => db.readingNotes.where('id').equals(id).count(), [id])

  useEffect(() => {
    if (noteId === null) return
    let cancelled = false
    void getReadingNote(noteId).then((row) => {
      if (cancelled) return
      if (!row) {
        setMissing(true)
        return
      }
      const c = contentOf(row)
      baseRef.current = c
      rememberedFinishRef.current = c.finishedDate
      const f = formOf(c)
      formRef.current = f
      setForm(f)
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [noteId])

  // Deleted on another device while open: stop saving, keep the input.
  useEffect(() => {
    if (exists === undefined) return
    if (exists > 0) {
      seenRef.current = true
      return
    }
    if (seenRef.current && !stoppedRef.current) {
      stoppedRef.current = true
      clearTimer()
      setRemoteDeleted(true)
    }
  }, [exists])

  function clearTimer() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  function isDirty(f: Form): boolean {
    const next = normalizeContent(toContent(f))
    if (next.title === '') return false
    if (baseRef.current === null) return true
    return Object.keys(changedFields(baseRef.current, next)).length > 0
  }

  async function flush() {
    clearTimer()
    const f = formRef.current
    if (stoppedRef.current || !isDirty(f)) return
    inFlightRef.current++
    try {
      const content = toContent(f)
      const result = await saveReadingNote(id, content, baseRef.current, createdRef.current)
      if (result === 'deleted') {
        stoppedRef.current = true
        setRemoteDeleted(true)
        return
      }
      baseRef.current = normalizeContent(content)
      createdRef.current = true
      if (formRef.current === f) setStatus('saved')
    } finally {
      inFlightRef.current--
    }
  }
  const flushRef = useRef(flush)
  flushRef.current = flush

  function scheduleSave() {
    clearTimer()
    timerRef.current = setTimeout(() => void flushRef.current(), AUTOSAVE_DELAY_MS)
  }

  function update(patch: Partial<Form>) {
    const next = { ...formRef.current, ...patch }
    formRef.current = next
    setForm(next)
    if (stoppedRef.current) return
    if (!isDirty(next)) {
      clearTimer()
      setStatus((s) => (s === 'pending' ? 'idle' : s))
      return
    }
    setStatus('pending')
    if (!composingRef.current) scheduleSave()
  }

  // Leaving (app hidden, tab closed, PWA reload) saves at once.
  useEffect(() => {
    function handleHide() {
      void flushRef.current()
    }
    function handleVisibility() {
      if (document.visibilityState === 'hidden') handleHide()
    }
    window.addEventListener('pagehide', handleHide)
    document.addEventListener('visibilitychange', handleVisibility)
    const unregister = registerSaveBusyCheck(
      () => timerRef.current !== null || inFlightRef.current > 0 || composingRef.current,
    )
    return () => {
      window.removeEventListener('pagehide', handleHide)
      document.removeEventListener('visibilitychange', handleVisibility)
      unregister()
      // Unmount (戻る): the write outlives the page.
      void flushRef.current()
    }
  }, [])

  const textProps = {
    onCompositionStart: () => {
      composingRef.current = true
    },
    onCompositionEnd: () => endComposition(),
    onBlur: () => endComposition(),
  }

  function endComposition() {
    if (!composingRef.current) return
    composingRef.current = false
    if (!stoppedRef.current && isDirty(formRef.current)) scheduleSave()
  }

  function setProgress(p: number) {
    const f = formRef.current
    if (p === f.progress) return
    if (p < PROGRESS_DONE && f.finishedDate) rememberedFinishRef.current = f.finishedDate
    const next = applyProgress(p, p >= PROGRESS_DONE ? f.finishedDate : undefined, todayStr(), rememberedFinishRef.current)
    update({ progress: next.progress, finishedDate: next.finishedDate })
  }

  function setYesterday() {
    const d = addDays(todayStr(), -1)
    rememberedFinishRef.current = d
    update({ finishedDate: d })
  }

  async function handleDelete() {
    stoppedRef.current = true
    clearTimer()
    if (createdRef.current) await deleteReadingNote(id)
    onBack()
  }

  // Keep the input as a new note (the old one was deleted elsewhere).
  function recreate() {
    const newNoteId = newId('r')
    baseRef.current = null
    createdRef.current = false
    seenRef.current = false
    stoppedRef.current = false
    setRemoteDeleted(false)
    setId(newNoteId)
  }
  // Save the recreated note once the new id is in place.
  const prevIdRef = useRef(id)
  useEffect(() => {
    if (prevIdRef.current === id) return
    prevIdRef.current = id
    setStatus('pending')
    void flushRef.current()
  }, [id])

  if (missing) {
    return (
      <div className="space-y-4 p-4">
        <p className="text-sm text-neutral-500">この記録は見つかりませんでした（削除された可能性があります）。</p>
        <button type="button" onClick={onBack} className="text-sm underline">
          戻る
        </button>
      </div>
    )
  }
  if (!loaded) return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>

  const today = todayStr()
  const titleEmpty = form.title.trim() === ''
  const locked = titleEmpty
  const inputClass =
    'w-full rounded border border-neutral-300 px-3 py-2 text-sm disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900'

  return (
    <div className="space-y-5 p-4 pb-16">
      <header className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="-m-2 p-2 text-sm underline">
          戻る
        </button>
        <h1 className="text-base font-medium">読書メモ</h1>
        <span aria-live="polite" className="w-12 text-right text-xs text-neutral-400">
          {status === 'pending' ? '保存中…' : status === 'saved' ? '保存済み' : ''}
        </span>
      </header>

      {remoteDeleted && (
        <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950/40">
          <p>この記録は他の端末で削除されました。入力は保存されていません。</p>
          <button
            type="button"
            onClick={recreate}
            disabled={titleEmpty}
            className="rounded bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
          >
            この内容で作り直す
          </button>
        </div>
      )}

      <Field label="タイトル（必須）" htmlFor="rn-title">
        <input
          id="rn-title"
          value={form.title}
          onChange={(e) => update({ title: e.target.value })}
          autoFocus={noteId === null}
          className={inputClass}
          {...textProps}
        />
        {titleEmpty && (
          <p className="text-xs text-neutral-400">
            {createdRef.current
              ? 'タイトルが空の間は保存されません（戻ると元のタイトルのままです）。'
              : 'タイトルを入れると保存されます。'}
          </p>
        )}
      </Field>

      <Field label="著者（任意）" htmlFor="rn-author">
        <input
          id="rn-author"
          value={form.author}
          onChange={(e) => update({ author: e.target.value })}
          disabled={locked}
          className={inputClass}
          {...textProps}
        />
      </Field>

      <Field label="ジャンル" htmlFor="rn-genre">
        <input
          id="rn-genre"
          value={form.genre}
          onChange={(e) => update({ genre: e.target.value })}
          disabled={locked}
          className={inputClass}
          {...textProps}
        />
        {genres.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {genres.map((g) => (
              <button
                key={g}
                type="button"
                disabled={locked}
                onClick={() => update({ genre: g })}
                aria-pressed={form.genre.trim() === g}
                className={`rounded-full border px-2.5 py-0.5 text-xs disabled:opacity-40 ${
                  form.genre.trim() === g
                    ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                    : 'border-neutral-300 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        )}
      </Field>

      <fieldset disabled={locked} className="space-y-2 disabled:opacity-40">
        <ScoreInput
          label="読了率"
          valueLabel={`${form.progress}%`}
          value={form.progress}
          onChange={(v) => v !== undefined && setProgress(v)}
          options={PROGRESS_OPTIONS}
          columns={5}
          allowClear={false}
        />
        {form.progress >= PROGRESS_DONE && form.finishedDate && (
          <p className="flex items-baseline gap-3 text-sm">
            <span className="text-neutral-500">読了日</span>
            <span>{dateLabel(form.finishedDate, today)}</span>
            {form.finishedDate === today && (
              <button type="button" onClick={setYesterday} className="-m-2 p-2 text-xs text-neutral-500 underline">
                昨日にする
              </button>
            )}
          </p>
        )}
      </fieldset>

      <Field label="概要" htmlFor="rn-summary">
        <AutoGrowTextarea
          id="rn-summary"
          value={form.summary}
          onChange={(e) => update({ summary: e.target.value })}
          placeholder="ひとことで言うと？"
          disabled={locked}
          className={inputClass}
          {...textProps}
        />
      </Field>

      <Field label="見どころ" htmlFor="rn-highlights">
        <AutoGrowTextarea
          id="rn-highlights"
          value={form.highlights}
          onChange={(e) => update({ highlights: e.target.value })}
          placeholder="人に勧めるならどこ？"
          disabled={locked}
          className={inputClass}
          {...textProps}
        />
      </Field>

      <Field label="その他" htmlFor="rn-note">
        <AutoGrowTextarea
          id="rn-note"
          value={form.note}
          onChange={(e) => update({ note: e.target.value })}
          placeholder="感想・気づいたことなど"
          disabled={locked}
          className={inputClass}
          {...textProps}
        />
      </Field>

      {createdRef.current && !remoteDeleted && (
        <div className="pt-4">
          {confirmDelete ? (
            <div className="space-y-2 rounded border border-red-200 p-3 text-sm dark:border-red-900">
              <p>この記録を削除しますか？（元に戻せません）</p>
              <div className="flex gap-3">
                <button type="button" onClick={() => setConfirmDelete(false)} className="rounded border px-3 py-1.5">
                  やめる
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="rounded bg-red-600 px-3 py-1.5 text-white"
                >
                  削除する
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="text-xs text-neutral-400 underline">
              この記録を削除
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="text-sm font-medium text-neutral-500">
        {label}
      </label>
      {children}
    </div>
  )
}

// Grows with its content (3 lines minimum) so long notes don't scroll inside
// a box of their own.
function AutoGrowTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [props.value])
  return <textarea ref={ref} rows={3} {...props} className={`${props.className ?? ''} resize-none overflow-hidden`} />
}
