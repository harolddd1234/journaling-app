import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getDailyPage, saveDailyPage } from '@/db/dailyPages'
import { getAppSettings } from '@/db/appSettings'
import { addDays } from '@/lib/date'
import type { DailyPageRecord, HealthLog } from '@/db/types'
import { HighlightInput } from './HighlightInput'
import { GratitudeSection } from './GratitudeSection'
import { StorySection } from './StorySection'
import { HealthLogSection } from './HealthLogSection'

const EMPTY_HEALTH_LOG: HealthLog = {
  moodScore: undefined,
  sleepQuality: undefined,
  morningCondition: undefined,
  motivation: undefined,
  breakfastEaten: undefined,
  alcoholConsumed: undefined,
  medicationTaken: undefined,
  bedTime: undefined,
  wakeTime: undefined,
  activityStartMinutes: undefined,
}
const AUTOSAVE_DELAY_MS = 600

interface DailyPageProps {
  date: string
  onChangeDate: (date: string) => void
  onOpenMonthly: () => void
}

interface PendingSave {
  date: string
  highlight: string
  gratitudeNotes: string[]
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
// input. highlight is excluded entirely since it's the record-completion
// signal and must never be prefilled.
function withPrevFallback(today: DailyPageRecord | undefined, prev: DailyPageRecord | undefined): HealthLog {
  return {
    moodScore: today?.moodScore,
    sleepQuality: today?.sleepQuality,
    morningCondition: today?.morningCondition,
    motivation: today?.motivation,
    breakfastEaten: today?.breakfastEaten,
    alcoholConsumed: today?.alcoholConsumed,
    medicationTaken: today?.medicationTaken,
    bedTime: today?.bedTime ?? prev?.bedTime,
    wakeTime: today?.wakeTime ?? prev?.wakeTime,
    activityStartMinutes: today?.activityStartMinutes,
  }
}

function filterGratitude(notes: string[]): string[] {
  return notes.map((s) => s.trim()).filter((s) => s !== '')
}

export function DailyPage({ date, onChangeDate, onOpenMonthly }: DailyPageProps) {
  const [loaded, setLoaded] = useState(false)
  const [highlight, setHighlight] = useState('')
  const [gratitudeNotes, setGratitudeNotes] = useState<string[]>([])
  const [storyEntries, setStoryEntries] = useState<string[]>([])
  const [healthLog, setHealthLog] = useState<HealthLog>(EMPTY_HEALTH_LOG)
  const [prevHealthLog, setPrevHealthLog] = useState<DailyPageRecord | undefined>(undefined)
  const [gratitudeOpen, setGratitudeOpen] = useState(false)
  const [storyOpen, setStoryOpen] = useState(false)
  const [healthLogOpen, setHealthLogOpen] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'pending' | 'saved'>('idle')
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const medicationEnabled = appSettings?.medicationTrackingEnabled ?? true

  // Skips the autosave effect's very first run right after a fetch populates
  // state, so loading a day's existing content doesn't immediately re-save it.
  const skipNextSaveRef = useRef(true)
  const pendingSaveRef = useRef<PendingSave | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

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
      gratitudeNotes: filterGratitude(pending.gratitudeNotes),
      storyEntries: pending.storyEntries,
      moodScore: pending.healthLog.moodScore,
      sleepQuality: pending.healthLog.sleepQuality,
      morningCondition: pending.healthLog.morningCondition,
      motivation: pending.healthLog.motivation,
      breakfastEaten: pending.healthLog.breakfastEaten,
      alcoholConsumed: pending.healthLog.alcoholConsumed,
      medicationTaken: pending.healthLog.medicationTaken,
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
      setGratitudeNotes(existing?.gratitudeNotes ?? [])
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
    pendingSaveRef.current = { date, highlight, gratitudeNotes, storyEntries, healthLog }
    setSaveStatus('pending')
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, AUTOSAVE_DELAY_MS)
  }, [date, highlight, gratitudeNotes, storyEntries, healthLog, loaded])

  if (!loaded) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  return (
    <div className="space-y-6 p-4">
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

      <HighlightInput value={highlight} onChange={setHighlight} />

      <div>
        <button
          type="button"
          onClick={() => setGratitudeOpen((open) => !open)}
          className="text-sm text-neutral-500 underline"
        >
          {gratitudeOpen ? '− 感謝日記を閉じる' : '＋ 感謝日記を書く（任意）'}
        </button>
        {gratitudeOpen && (
          <div className="mt-3">
            <GratitudeSection value={gratitudeNotes} onChange={setGratitudeNotes} />
          </div>
        )}
      </div>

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
              medicationEnabled={medicationEnabled}
            />
          </div>
        )}
      </div>

      <p aria-live="polite" className="text-center text-xs text-neutral-400">
        {saveStatus === 'pending' ? '保存中…' : saveStatus === 'saved' ? '保存済み' : ' '}
      </p>
    </div>
  )
}
