import { useEffect, useRef, useState } from 'react'
import { getDailyPage, saveDailyPage } from '@/db/dailyPages'
import { addDays } from '@/lib/date'
import type { Kpt } from '@/db/types'
import { HighlightInput } from './HighlightInput'
import { KptSection } from './KptSection'
import { MoodScoreInput } from './MoodScoreInput'

const EMPTY_KPT: Kpt = { keep: [], problem: [], try: [] }
const AUTOSAVE_DELAY_MS = 600

interface DailyPageProps {
  date: string
  onChangeDate: (date: string) => void
  onOpenMonthly: () => void
}

interface PendingSave {
  date: string
  highlight: string
  kpt: Kpt
  moodScore: number | undefined
}

function filterKpt(kpt: Kpt): Kpt {
  return {
    keep: kpt.keep.map((s) => s.trim()).filter((s) => s !== ''),
    problem: kpt.problem.map((s) => s.trim()).filter((s) => s !== ''),
    try: kpt.try.map((s) => s.trim()).filter((s) => s !== ''),
  }
}

export function DailyPage({ date, onChangeDate, onOpenMonthly }: DailyPageProps) {
  const [loaded, setLoaded] = useState(false)
  const [highlight, setHighlight] = useState('')
  const [kpt, setKpt] = useState<Kpt>(EMPTY_KPT)
  const [moodScore, setMoodScore] = useState<number | undefined>(undefined)
  const [kptOpen, setKptOpen] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'pending' | 'saved'>('idle')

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
      kpt: filterKpt(pending.kpt),
      moodScore: pending.moodScore,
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
    void getDailyPage(date).then((existing) => {
      if (cancelled) return
      setHighlight(existing?.highlight ?? '')
      setKpt(existing?.kpt ?? EMPTY_KPT)
      setMoodScore(existing?.moodScore)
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
    pendingSaveRef.current = { date, highlight, kpt, moodScore }
    setSaveStatus('pending')
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, AUTOSAVE_DELAY_MS)
  }, [date, highlight, kpt, moodScore, loaded])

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
          onClick={() => setKptOpen((open) => !open)}
          className="text-sm text-neutral-500 underline"
        >
          {kptOpen ? '− 振り返りを閉じる' : '＋ 振り返りを書く（任意）'}
        </button>
        {kptOpen && (
          <div className="mt-3">
            <KptSection value={kpt} onChange={setKpt} />
          </div>
        )}
      </div>

      <MoodScoreInput value={moodScore} onChange={setMoodScore} />

      <p aria-live="polite" className="text-center text-xs text-neutral-400">
        {saveStatus === 'pending' ? '保存中…' : saveStatus === 'saved' ? '保存済み' : ' '}
      </p>
    </div>
  )
}
