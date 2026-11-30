import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDailyPage, saveDailyPage } from '@/db/dailyPages'
import { getAppSettings } from '@/db/appSettings'
import { getMonthlyPage } from '@/db/monthlyPages'
import { addDays, toMonthId } from '@/lib/date'
import { normalizeCustomFlagLabels } from '@/lib/customFlags'
import { initialHealthLog } from '@/lib/healthLog'
import {
  applyDraft,
  draftMatchesEntry,
  isDraftCommittable,
  isDraftEmpty,
  newDraft,
  type StoryDraft,
} from '@/lib/storyEntry'
import { clearStoredDraft, loadStoredDraft, saveStoredDraft } from '@/lib/storyDraftStore'
import type { DailyPageRecord, HealthLog, StoryEntry } from '@/db/types'
import { MarqueeText } from '@/components/MarqueeText'
import { HighlightInput } from './HighlightInput'
import { StorySection } from './StorySection'
import { HealthLogSection } from './HealthLogSection'
import { HabitTrackerSection } from './HabitTrackerSection'

const EMPTY_HEALTH_LOG: HealthLog = initialHealthLog(undefined, undefined)
// 旧600ms。IMEの変換確定への干渉と保存負荷を下げるため延長した。伸ばした
// ぶんの取りこぼしは、下の pagehide / visibilitychange=hidden での flush で補う。
const AUTOSAVE_DELAY_MS = 1500

interface DailyPageProps {
  date: string
  onChangeDate: (date: string) => void
  onOpenMonthly: () => void
  onOpenSchedule: () => void
}

interface PendingSave {
  date: string
  highlight: string
  storyEntries: StoryEntry[]
  healthLog: HealthLog
}

/**
 * A stored draft worth reopening for this day's entries, or null. An edit
 * draft whose entry is gone or unchanged is dropped; a new draft whose id was
 * already committed (e.g. on hide) reopens as an edit of it.
 */
function restorableDraft(date: string, entries: StoryEntry[]): StoryDraft | null {
  const stored = loadStoredDraft(date)
  if (!stored) return null
  const entry = entries.find((e) => e.id === stored.id)
  if (stored.mode === 'edit' && (!entry || draftMatchesEntry(stored, entry))) {
    clearStoredDraft(date)
    return null
  }
  if (entry && !entry.structured) {
    clearStoredDraft(date)
    return null
  }
  return entry ? { ...stored, mode: 'edit' } : stored
}

export function DailyPage({ date, onChangeDate, onOpenMonthly, onOpenSchedule }: DailyPageProps) {
  const [loaded, setLoaded] = useState(false)
  const [highlight, setHighlight] = useState('')
  const [storyEntries, setStoryEntries] = useState<StoryEntry[]>([])
  // The one open 「出来事を記録」 form. Lives here, not in StorySection, so it
  // survives the section collapsing and is reachable from the leave handlers
  // below. Not part of the autosave: it only reaches storyEntries on commit.
  const [draft, setDraft] = useState<StoryDraft | null>(null)
  const [draftRestored, setDraftRestored] = useState(false)
  const [healthLog, setHealthLog] = useState<HealthLog>(EMPTY_HEALTH_LOG)
  const [prevHealthLog, setPrevHealthLog] = useState<DailyPageRecord | undefined>(undefined)
  const [storyOpen, setStoryOpen] = useState(false)
  const [healthLogOpen, setHealthLogOpen] = useState(false)
  const [habitTrackerOpen, setHabitTrackerOpen] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'pending' | 'saved'>('idle')
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const monthId = toMonthId(date)
  const monthlyPage = useLiveQuery(() => getMonthlyPage(monthId), [monthId])
  const topGoals = monthlyPage?.goals.filter((g) => monthlyPage.topGoalIds.includes(g.id))
  // Stable reference unless appSettings actually changes, so the memoized
  // HealthLogSection doesn't re-render on every keystroke elsewhere (the
  // `?? normalize(undefined)` fallback would otherwise be a fresh array each render).
  const customFlagLabels = useMemo(
    () => appSettings?.customFlagLabels ?? normalizeCustomFlagLabels(undefined),
    [appSettings],
  )

  // Skips the autosave effect's very first run right after a fetch populates
  // state, so loading a day's existing content doesn't immediately re-save it.
  const skipNextSaveRef = useRef(true)
  const pendingSaveRef = useRef<PendingSave | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // True between compositionstart and compositionend of any text field in this
  // page (IME conversion in progress). While true we don't arm the autosave
  // timer, so a save + re-render can't land mid-composition and force-commit
  // the candidate on some Android/IME setups.
  const isComposingRef = useRef(false)
  // Synchronous mirrors for the leave handlers, which run from listeners bound
  // on the first render (so they must read refs, never state). committedRef is
  // the latest loaded state of the date in loadedDateRef; it is only written
  // from effects, and only once that date's fetch has landed, so a leave
  // handler can never pair one date with another date's entries.
  const draftRef = useRef<StoryDraft | null>(null)
  const committedRef = useRef<PendingSave | null>(null)
  const loadedDateRef = useRef<string | null>(null)

  // useCallback (refs and state setters only): StorySection is memoized to
  // avoid re-rendering its textareas mid IME composition, so the callbacks
  // passed to it must keep their identity.
  const updateDraft = useCallback((next: StoryDraft | null) => {
    draftRef.current = next
    setDraft(next)
    // Backed up on every change (not just on leave): iOS can kill a PWA in
    // the background without firing pagehide.
    if (next !== null) {
      if (isDraftEmpty(next)) clearStoredDraft(next.date)
      else saveStoredDraft(next)
    }
  }, [])

  const closeDraft = useCallback(() => {
    const d = draftRef.current
    if (d) clearStoredDraft(d.date)
    draftRef.current = null
    setDraft(null)
    setDraftRestored(false)
  }, [])

  /**
   * Leave rule for an open form (spec 更新履歴 2026-11-30):
   * - 'stay' (app hidden / pagehide, page may come back): commit if the
   *   required fields are in, keeping the form open as an edit of the entry.
   * - 'close' (story section collapsed): commit and close the form.
   * - 'leave' (date change / unmount): commit; state is about to be dropped.
   * Not committable: the localStorage backup (kept on every change) stays, so
   * the draft reopens next time this day is shown.
   */
  const commitDraftOnLeave = useCallback((kind: 'stay' | 'close' | 'leave') => {
    const d = draftRef.current
    if (d === null) return
    const base = committedRef.current
    if (!isDraftCommittable(d) || base === null || base.date !== d.date) {
      if (kind !== 'stay') {
        draftRef.current = null
        setDraft(null)
        setDraftRestored(false)
      }
      return
    }
    const next = applyDraft(base.storyEntries, d, new Date())
    if (next !== base.storyEntries) {
      // Start from the newest pending save of this date if there is one: it
      // is the same state, but keeps an unsaved highlight/health edit intact.
      const pending = pendingSaveRef.current
      const from = pending !== null && pending.date === d.date ? pending : base
      pendingSaveRef.current = { ...from, storyEntries: next }
      committedRef.current = { ...base, storyEntries: next }
    }
    if (kind === 'leave') {
      clearStoredDraft(d.date)
      draftRef.current = null
      return
    }
    setStoryEntries(next)
    if (kind === 'close') {
      closeDraft()
    } else {
      updateDraft({ ...d, mode: 'edit' })
    }
  }, [closeDraft, updateDraft])

  function scheduleSave() {
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, AUTOSAVE_DELAY_MS)
  }

  function flush() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const pending = pendingSaveRef.current
    if (pending === null) return
    pendingSaveRef.current = null
    void saveDailyPage(pending.date, {
      ...pending.healthLog,
      highlight: pending.highlight,
      storyEntries: pending.storyEntries,
    }).then(() => setSaveStatus('saved'))
  }

  // A one-shot fetch per date, not a live subscription: this page is the only
  // writer of its own row, so there is nothing external to react to. Reacting
  // to our own save (as useLiveQuery would) only reset local state back to a
  // value it already held, for no benefit and at the cost of a flash-of-empty
  // render before the fetch resolves.
  useEffect(() => {
    let cancelled = false
    setLoaded(false)
    setSaveStatus('idle')
    skipNextSaveRef.current = true
    loadedDateRef.current = null
    committedRef.current = null
    draftRef.current = null
    setDraft(null)
    setDraftRestored(false)
    void Promise.all([getDailyPage(date), getDailyPage(addDays(date, -1))]).then(([existing, prev]) => {
      if (cancelled) return
      const entries = existing?.storyEntries ?? []
      const healthLog = initialHealthLog(existing, prev)
      setHighlight(existing?.highlight ?? '')
      setStoryEntries(entries)
      setHealthLog(healthLog)
      setPrevHealthLog(prev)
      loadedDateRef.current = date
      committedRef.current = { date, highlight: existing?.highlight ?? '', storyEntries: entries, healthLog }
      const restored = restorableDraft(date, entries)
      if (restored) {
        draftRef.current = restored
        setDraft(restored)
        setDraftRestored(true)
        setStoryOpen(true)
      }
      setLoaded(true)
    })
    return () => {
      cancelled = true
      // Leaving this date (navigation or unmount): commit an open form, then
      // don't wait out the debounce.
      commitDraftOnLeave('leave')
      flush()
    }
    // commitDraftOnLeave is stable (useCallback over refs/setters only).
  }, [date, commitDraftOnLeave])

  // Keep committedRef on the current state of the loaded date (see above).
  useEffect(() => {
    if (!loaded || loadedDateRef.current !== date) return
    committedRef.current = { date, highlight, storyEntries, healthLog }
  }, [date, highlight, storyEntries, healthLog, loaded])

  useEffect(() => {
    if (!loaded) return
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false
      return
    }
    pendingSaveRef.current = { date, highlight, storyEntries, healthLog }
    // Immediate, regardless of the debounce: the user should see "保存中…" the
    // moment they type. Re-setting the same value is a no-op re-render.
    setSaveStatus('pending')
    // Don't start the timer while an IME composition is active. compositionend
    // is normally followed by a final onChange, which re-runs this effect and
    // arms the timer then; endComposition() below is the fallback if it isn't.
    if (isComposingRef.current) return
    scheduleSave()
  }, [date, highlight, storyEntries, healthLog, loaded])

  // Debounce delay is long enough that closing the tab, an OS tab discard, or
  // the PWA autoUpdate reload could drop the last edit. flush() on the way out.
  useEffect(() => {
    // Both count as 'stay': the page can come back (app switch, notification
    // centre, bfcache), so the form stays open as an edit of what was saved.
    function handlePageHide() {
      commitDraftOnLeave('stay')
      flush()
    }
    function handleVisibility() {
      if (document.visibilityState !== 'hidden') return
      commitDraftOnLeave('stay')
      flush()
    }
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [commitDraftOnLeave])

  function handleCompositionStart() {
    isComposingRef.current = true
  }

  // Fires on compositionend and on blur (focus moving to another field can
  // swallow compositionend). Clearing the flag on blur too keeps it from
  // sticking true and silently freezing autosave for the rest of the visit.
  function endComposition() {
    if (!isComposingRef.current) return
    isComposingRef.current = false
    if (pendingSaveRef.current !== null) scheduleSave()
  }

  function toggleStory() {
    if (storyOpen) {
      // Collapsing unmounts the section: apply the leave rule first.
      commitDraftOnLeave('close')
      setStoryOpen(false)
      return
    }
    setStoryOpen(true)
    // A draft backed up when the section was closed earlier on this day.
    if (draftRef.current === null) {
      const restored = restorableDraft(date, storyEntries)
      if (restored) {
        draftRef.current = restored
        setDraft(restored)
        setDraftRestored(true)
      }
    }
  }

  const startNewDraft = useCallback(() => {
    setDraftRestored(false)
    updateDraft(newDraft(date, new Date()))
  }, [date, updateDraft])

  if (!loaded) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  return (
    <div
      className="space-y-6 p-4"
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={endComposition}
      onBlur={endComposition}
    >
      <header className="flex items-center justify-between">
        <button type="button" onClick={() => onChangeDate(addDays(date, -1))} aria-label="前の日">
          ←
        </button>
        <h1 className="text-lg font-medium">{date}</h1>
        <button type="button" onClick={() => onChangeDate(addDays(date, 1))} aria-label="次の日">
          →
        </button>
      </header>

      <div className="flex items-center gap-4">
        <button type="button" onClick={onOpenMonthly} className="text-sm underline">
          月次ページへ
        </button>
        <button type="button" onClick={onOpenSchedule} className="text-sm underline">
          スケジュールへ
        </button>
      </div>

      {topGoals && topGoals.length > 0 && (
        <MarqueeText
          text={`今月の目標: ${topGoals.map((g) => g.text).join('　/　')}`}
          className="text-xs text-neutral-400"
        />
      )}

      <HighlightInput value={highlight} onChange={setHighlight} />

      <div>
        <button type="button" onClick={toggleStory} className="text-sm text-neutral-500 underline">
          {storyOpen ? '− ストーリー日記を閉じる' : '＋ ストーリー日記を書く（任意）'}
        </button>
        {storyOpen && (
          <div className="mt-3">
            <StorySection
              date={date}
              value={storyEntries}
              onChange={setStoryEntries}
              draft={draft}
              onDraftChange={updateDraft}
              onDraftClose={closeDraft}
              onStartNew={startNewDraft}
              restored={draftRestored}
            />
          </div>
        )}
      </div>

      <div>
        <button
          type="button"
          onClick={() => setHealthLogOpen((open) => !open)}
          className="text-sm text-neutral-500 underline"
        >
          {healthLogOpen ? '− 体調ログを閉じる' : '＋ 体調ログを書く（任意）'}
        </button>
        {healthLogOpen && (
          <div className="mt-3">
            <HealthLogSection
              value={healthLog}
              prevValue={prevHealthLog}
              onChange={setHealthLog}
              customFlagLabels={customFlagLabels}
            />
          </div>
        )}
      </div>

      <div>
        <button
          type="button"
          onClick={() => setHabitTrackerOpen((open) => !open)}
          className="text-sm text-neutral-500 underline"
        >
          {habitTrackerOpen ? '− 習慣トラッカーを閉じる' : '＋ 習慣トラッカーを記録する（任意）'}
        </button>
        {habitTrackerOpen && (
          <div className="mt-3">
            <HabitTrackerSection date={date} />
          </div>
        )}
      </div>

      <p aria-live="polite" className="text-center text-xs text-neutral-400">
        {saveStatus === 'pending' ? '保存中…' : saveStatus === 'saved' ? '保存済み' : ' '}
      </p>
    </div>
  )
}
