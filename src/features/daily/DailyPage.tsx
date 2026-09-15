import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDailyPage, saveDailyPage } from '@/db/dailyPages'
import { getAppSettings } from '@/db/appSettings'
import { getMonthlyPage } from '@/db/monthlyPages'
import { addDays, toMonthId } from '@/lib/date'
import { normalizeCustomFlagLabels, normalizeCustomFlags } from '@/lib/customFlags'
import type { DailyPageRecord, HealthLog } from '@/db/types'
import { MarqueeText } from '@/components/MarqueeText'
import { HighlightInput } from './HighlightInput'
import { StorySection } from './StorySection'
import { HealthLogSection } from './HealthLogSection'
import { HabitTrackerSection } from './HabitTrackerSection'

const EMPTY_HEALTH_LOG: HealthLog = {
  moodScore: undefined,
  sleepQuality: undefined,
  morningCondition: undefined,
  motivation: undefined,
  focusScore: undefined,
  alcoholAmount: undefined,
  customFlags: normalizeCustomFlags(undefined),
  bedTime: undefined,
  wakeTime: undefined,
  activityStartMinutes: undefined,
}
// 旧600ms。IMEの変換確定への干渉と保存負荷を下げるため延長した。伸ばした
// ぶんの取りこぼしは、下の pagehide / visibilitychange=hidden での flush で補う。
const AUTOSAVE_DELAY_MS = 1500

interface DailyPageProps {
  date: string
  onChangeDate: (date: string) => void
  onOpenMonthly: () => void
}

interface PendingSave {
  date: string
  highlight: string
  storyEntries: string[]
  healthLog: HealthLog
}

// Time fields still inherit yesterday's value directly into today's editable
// state (prefilled and savable as-is). Score-like fields deliberately do NOT:
// they're only ever set by the user tapping a button (see ScoreInput's and
// YesNoInput's prevValue hint), so an untouched value must stay undefined
// here rather than silently becoming today's saved value. activityStartMinutes
// is a freshly-measured duration each day (not a carried-over clock time), so
// it belongs in this same "no fallback" bucket despite being a plain number
// input. focusScore/alcoholAmount are new fixed fields in the same bucket
// (fresh per-day scores, not carried-over state). highlight is excluded
// entirely since it's the record-completion signal and must never be prefilled.
function withPrevFallback(today: DailyPageRecord | undefined, prev: DailyPageRecord | undefined): HealthLog {
  return {
    moodScore: today?.moodScore,
    sleepQuality: today?.sleepQuality,
    morningCondition: today?.morningCondition,
    motivation: today?.motivation,
    focusScore: today?.focusScore,
    alcoholAmount: today?.alcoholAmount,
    customFlags: normalizeCustomFlags(today?.customFlags),
    bedTime: today?.bedTime ?? prev?.bedTime,
    wakeTime: today?.wakeTime ?? prev?.wakeTime,
    activityStartMinutes: today?.activityStartMinutes,
  }
}

export function DailyPage({ date, onChangeDate, onOpenMonthly }: DailyPageProps) {
  const [loaded, setLoaded] = useState(false)
  const [highlight, setHighlight] = useState('')
  const [storyEntries, setStoryEntries] = useState<string[]>([])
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
      highlight: pending.highlight,
      storyEntries: pending.storyEntries,
      moodScore: pending.healthLog.moodScore,
      sleepQuality: pending.healthLog.sleepQuality,
      morningCondition: pending.healthLog.morningCondition,
      motivation: pending.healthLog.motivation,
      focusScore: pending.healthLog.focusScore,
      alcoholAmount: pending.healthLog.alcoholAmount,
      customFlags: pending.healthLog.customFlags,
      bedTime: pending.healthLog.bedTime,
      wakeTime: pending.healthLog.wakeTime,
      activityStartMinutes: pending.healthLog.activityStartMinutes,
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
    void Promise.all([getDailyPage(date), getDailyPage(addDays(date, -1))]).then(([existing, prev]) => {
      if (cancelled) return
      setHighlight(existing?.highlight ?? '')
      setStoryEntries(existing?.storyEntries ?? [])
      setHealthLog(withPrevFallback(existing, prev))
      setPrevHealthLog(prev)
      setLoaded(true)
    })
    return () => {
      cancelled = true
      // Leaving this date (navigation or unmount): don't wait out the debounce.
      flush()
    }
  }, [date])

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
    function handlePageHide() {
      flush()
    }
    function handleVisibility() {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [])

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

      <button type="button" onClick={onOpenMonthly} className="text-sm underline">
        月次ページへ
      </button>

      {topGoals && topGoals.length > 0 && (
        <MarqueeText
          text={`今月の目標: ${topGoals.map((g) => g.text).join('　/　')}`}
          className="text-xs text-neutral-400"
        />
      )}

      <HighlightInput value={highlight} onChange={setHighlight} />

      <div>
        <button
          type="button"
          onClick={() => setStoryOpen((open) => !open)}
          className="text-sm text-neutral-500 underline"
        >
          {storyOpen ? '− ストーリー日記を閉じる' : '＋ ストーリー日記を書く（任意）'}
        </button>
        {storyOpen && (
          <div className="mt-3">
            <StorySection value={storyEntries} onChange={setStoryEntries} />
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
