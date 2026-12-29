import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { deleteRoughDay, getDailyPage, patchDailyFields, saveRoughDay } from '@/db/dailyPages'
import { todayStr } from '@/lib/date'
import { normalizeRoughDay, ROUGH_BED_BANDS, ROUGH_TAGS, ROUGH_WAKE_BANDS, type RoughDayPatch } from '@/lib/roughDay'
import type { RoughTag } from '@/db/types'
import { weekdayLabel } from './format'

interface RoughDayPageProps {
  date: string
  /** ← 通常の記録に戻る (that day's daily page). Also where a delete lands. */
  onOpenDaily: () => void
  /** ［終わる］: the monthly page, so the normal fields are not shown (spec 2026-12-29). */
  onFinish: () => void
}

const SCORES = [1, 2, 3, 4, 5] as const
const HIGHLIGHT_SAVE_MS = 800

function choiceClass(selected: boolean): string {
  return `min-h-11 rounded border px-2 text-sm ${
    selected
      ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
      : 'border-neutral-300 dark:border-neutral-700'
  }`
}

/** 不調日モード (spec 更新履歴 2026-12-29「不調日モードの画面」「保存」). */
export function RoughDayPage({ date, onOpenDaily, onFinish }: RoughDayPageProps) {
  // Wrapped so "no page yet" (undefined) is told apart from "still loading".
  const result = useLiveQuery(async () => ({ page: await getDailyPage(date) }), [date])
  const loaded = result !== undefined
  const page = result?.page
  const rough = normalizeRoughDay(page?.roughDay)
  const condition = page?.morningCondition

  const [savedFlash, setSavedFlash] = useState(false)
  const flashTimer = useRef<number | undefined>(undefined)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // ひとこと: typed locally, saved after a pause (not mid IME composition) and on leaving.
  const [highlight, setHighlight] = useState<string | null>(null)
  const highlightRef = useRef<string | null>(null)
  const composingRef = useRef(false)
  const timerRef = useRef<number | undefined>(undefined)
  const shownHighlight = highlight ?? page?.highlight ?? ''

  useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  function run(p: Promise<void>) {
    p.then(() => setError(null)).catch(() => setError('保存できませんでした。もう一度押してください。'))
  }

  function tap(patch: RoughDayPatch) {
    run(saveRoughDay(date, patch))
  }

  function pickCondition(score: number) {
    // Re-tapping keeps the value (体調 is required here); still creates the roughDay.
    run(
      (async () => {
        await saveRoughDay(date)
        if (score !== condition) await patchDailyFields(date, { morningCondition: score })
      })(),
    )
    setSavedFlash(true)
    window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setSavedFlash(false), 2000)
  }

  function flushHighlight(): Promise<void> {
    window.clearTimeout(timerRef.current)
    const v = highlightRef.current
    if (v === null) return Promise.resolve()
    highlightRef.current = null
    return patchDailyFields(date, { highlight: v })
  }

  function changeHighlight(v: string) {
    setHighlight(v)
    highlightRef.current = v
    window.clearTimeout(timerRef.current)
    if (composingRef.current) return
    timerRef.current = window.setTimeout(() => run(flushHighlight()), HIGHLIGHT_SAVE_MS)
  }

  // Leaving the screen any way saves the ひとこと. The screen is keyed by date
  // (App), so one instance only ever writes its own day.
  const flushRef = useRef(flushHighlight)
  flushRef.current = flushHighlight
  useEffect(() => {
    return () => {
      void flushRef.current().catch(() => undefined)
    }
  }, [])

  async function leave(to: () => void) {
    try {
      await flushHighlight()
    } catch {
      // The unmount flush retries; leaving must not be blocked.
    }
    to()
  }

  async function remove() {
    try {
      await flushHighlight()
      await deleteRoughDay(date)
      onOpenDaily()
    } catch {
      setError('消せませんでした。もう一度押してください。')
    }
  }

  const isPast = date < todayStr()
  const needCondition = rough !== undefined && condition === undefined

  return (
    <div className="space-y-6 p-4 pb-16">
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => void leave(onOpenDaily)} className="-mx-2 min-h-11 px-2 text-sm text-neutral-500">
          ← 通常の記録に戻る
        </button>
      </div>

      <header className="space-y-1">
        <p className="text-sm text-neutral-500">不調日モード</p>
        <h1 className="text-2xl font-medium">
          {Number(date.slice(5, 7))}/{Number(date.slice(8, 10))}（{weekdayLabel(date)}）
          {isPast && <span className="ml-2 align-middle text-sm font-normal text-neutral-500">あとから入力</span>}
        </h1>
        <p className="text-sm text-neutral-500">体調だけでOK。あとは戻ってから振り返りで書けます</p>
      </header>

      {!loaded ? (
        <p className="text-sm text-neutral-500">読み込み中...</p>
      ) : (
        <>
          <section className="space-y-2" aria-labelledby="rough-condition">
            <div className="flex items-baseline justify-between">
              <h2 id="rough-condition" className="text-sm font-medium text-neutral-500">
                起床時の体調（必須）
              </h2>
              <span aria-live="polite" className="text-xs text-neutral-500">
                {savedFlash ? '保存しました' : ''}
              </span>
            </div>
            <div role="group" aria-labelledby="rough-condition" className="grid grid-cols-5 gap-2">
              {SCORES.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={condition === n}
                  onClick={() => pickCondition(n)}
                  className={`h-14 rounded border text-lg ${
                    condition === n
                      ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                      : 'border-neutral-300 dark:border-neutral-700'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="flex justify-between text-xs text-neutral-400" aria-hidden="true">
              <span>とても悪い</span>
              <span>とても良い</span>
            </div>
            <p aria-live="polite" className="text-xs text-neutral-500">
              {needCondition ? '体調を選んでください' : ''}
            </p>
          </section>

          <BandGroup
            title="寝た時間帯"
            options={ROUGH_BED_BANDS}
            value={rough?.bedBand ?? null}
            onPick={(v) => tap({ bedBand: v })}
          />
          <BandGroup
            title="起きた時間帯"
            options={ROUGH_WAKE_BANDS}
            value={rough?.wakeBand ?? null}
            onPick={(v) => tap({ wakeBand: v })}
          />

          <section className="space-y-2" aria-labelledby="rough-tags">
            <h2 id="rough-tags" className="text-sm font-medium text-neutral-500">
              今の状態（当てはまるものだけ）
            </h2>
            <div role="group" aria-labelledby="rough-tags" className="flex flex-wrap gap-2">
              {ROUGH_TAGS.map((t) => {
                const on = rough?.tags.includes(t.value as RoughTag) ?? false
                return (
                  <button
                    key={t.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => tap(on ? { tagOff: t.value } : { tagOn: t.value })}
                    className={`${choiceClass(on)} px-3`}
                  >
                    {t.label}
                  </button>
                )
              })}
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-medium text-neutral-500">予定</h2>
            <button
              type="button"
              aria-pressed={rough?.cancelledPlans === true}
              onClick={() => tap({ cancelledPlans: rough?.cancelledPlans === true ? null : true })}
              className={`${choiceClass(rough?.cancelledPlans === true)} w-full`}
            >
              予定をキャンセルした・休んだ
            </button>
          </section>

          <section className="space-y-2">
            <label htmlFor="rough-highlight" className="text-sm font-medium text-neutral-500">
              ひとこと（書けたら）
            </label>
            <input
              id="rough-highlight"
              type="text"
              value={shownHighlight}
              onChange={(e) => changeHighlight(e.target.value)}
              onCompositionStart={() => {
                composingRef.current = true
              }}
              onCompositionEnd={(e) => {
                composingRef.current = false
                changeHighlight(e.currentTarget.value)
              }}
              onBlur={() => run(flushHighlight())}
              className="w-full rounded border border-neutral-300 px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
            />
          </section>

          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={() => void leave(onFinish)}
            className="min-h-12 w-full rounded bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
          >
            終わる
          </button>

          {rough !== undefined && (
            <div className="pt-8">
              {confirmDelete ? (
                <div className="space-y-3 rounded border border-neutral-300 p-3 text-sm dark:border-neutral-700">
                  <p>この日の不調日モードの記録を消しますか？ 体調とひとことは残ります。</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-11 flex-1 rounded border border-neutral-300 dark:border-neutral-700"
                    >
                      やめる
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove()}
                      className="min-h-11 flex-1 rounded border border-red-300 text-red-700 dark:border-red-800 dark:text-red-400"
                    >
                      消す
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-11 text-sm text-neutral-500 underline underline-offset-4"
                >
                  不調日モードの記録を消す
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

interface BandGroupProps<T extends string> {
  title: string
  options: readonly { value: T; label: string }[]
  value: T | null
  onPick: (v: T | null) => void
}

// 5 choices as 3 + 2 rows (a 375px row of 5 squeezes 「わからない」. UI/UX review).
function BandGroup<T extends string>({ title, options, value, onPick }: BandGroupProps<T>) {
  const id = `band-${title}`
  return (
    <section className="space-y-2" aria-labelledby={id}>
      <h2 id={id} className="text-sm font-medium text-neutral-500">
        {title}
      </h2>
      <div role="group" aria-labelledby={id} className="grid grid-cols-3 gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onPick(value === o.value ? null : o.value)}
            className={choiceClass(value === o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </section>
  )
}
