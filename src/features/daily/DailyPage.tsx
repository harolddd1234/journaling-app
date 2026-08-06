import { useEffect, useState } from 'react'
import { getDailyPage, saveDailyPage } from '@/db/dailyPages'
import { addDays } from '@/lib/date'
import type { Kpt } from '@/db/types'
import { HighlightInput } from './HighlightInput'
import { KptSection } from './KptSection'
import { MoodScoreInput } from './MoodScoreInput'

const EMPTY_KPT: Kpt = { keep: [], problem: [], try: [] }

interface DailyPageProps {
  date: string
  onChangeDate: (date: string) => void
  onOpenMonthly: () => void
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
  const [justSaved, setJustSaved] = useState(false)

  // A one-shot fetch per date, not a live subscription: this page is the only
  // writer of its own row, so there is nothing external to react to. Reacting
  // to our own save (as useLiveQuery would) only reset local state back to a
  // value it already held, for no benefit and at the cost of a flash-of-empty
  // render before the fetch resolves.
  useEffect(() => {
    let cancelled = false
    setLoaded(false)
    setJustSaved(false)
    void getDailyPage(date).then((existing) => {
      if (cancelled) return
      setHighlight(existing?.highlight ?? '')
      setKpt(existing?.kpt ?? EMPTY_KPT)
      setMoodScore(existing?.moodScore)
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [date])

  const canSave = highlight.trim() !== ''

  async function handleSave() {
    if (!canSave) return
    await saveDailyPage(date, { highlight, kpt: filterKpt(kpt), moodScore })
    setJustSaved(true)
  }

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

      <HighlightInput
        value={highlight}
        onChange={(v) => {
          setHighlight(v)
          setJustSaved(false)
        }}
      />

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
            <KptSection
              value={kpt}
              onChange={(v) => {
                setKpt(v)
                setJustSaved(false)
              }}
            />
          </div>
        )}
      </div>

      <MoodScoreInput
        value={moodScore}
        onChange={(v) => {
          setMoodScore(v)
          setJustSaved(false)
        }}
      />

      <button
        type="button"
        onClick={() => void handleSave()}
        disabled={!canSave}
        className="w-full rounded bg-neutral-900 py-2 text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
      >
        {justSaved ? '保存しました ✓' : '保存する'}
      </button>
    </div>
  )
}
