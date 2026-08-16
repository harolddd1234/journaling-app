import { useEffect, useRef, useState } from 'react'
import { saveReviewInsight } from '@/db/reviewInsights'
import type { ReviewInsightRecord } from '@/db/types'

const AUTOSAVE_DELAY_MS = 600

interface WeeklyReviewFormProps {
  weekKey: string
  insight: ReviewInsightRecord
}

interface PendingSave {
  weekKey: string
  recurringMistakes: string
  improvements: string
  nextWeekFocus: string
}

const textareaClass =
  'w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900'

// 呼び出し側（WeeklyReviewPage）が key={`${weekKey}_${insight.generatedAt}`} を
// 指定してこのコンポーネントを再マウントする前提。週送りや再生成のたびに新しい
// インスタンスとして初期化されるため、propsが変わった時の手動リセットは不要。
export function WeeklyReviewForm({ weekKey, insight }: WeeklyReviewFormProps) {
  const [recurringMistakes, setRecurringMistakes] = useState(insight.recurringMistakes)
  const [improvements, setImprovements] = useState(insight.improvements)
  const [nextWeekFocus, setNextWeekFocus] = useState(insight.nextWeekFocus)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'pending' | 'saved'>('idle')

  // マウント直後の1回だけ、初期値そのままの保存をスキップする（未編集を
  // edited:trueにしてしまうのを防ぐ）。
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
    void saveReviewInsight(pending.weekKey, {
      recurringMistakes: pending.recurringMistakes,
      improvements: pending.improvements,
      nextWeekFocus: pending.nextWeekFocus,
      edited: true,
    }).then(() => setSaveStatus('saved'))
  }

  useEffect(() => {
    return () => flush()
  }, [])

  useEffect(() => {
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false
      return
    }
    pendingSaveRef.current = { weekKey, recurringMistakes, improvements, nextWeekFocus }
    setSaveStatus('pending')
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, AUTOSAVE_DELAY_MS)
  }, [weekKey, recurringMistakes, improvements, nextWeekFocus])

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-medium text-neutral-500">再発ミス</h3>
        <textarea
          value={recurringMistakes}
          onChange={(e) => setRecurringMistakes(e.target.value)}
          rows={3}
          className={textareaClass}
        />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-medium text-neutral-500">改善</h3>
        <textarea
          value={improvements}
          onChange={(e) => setImprovements(e.target.value)}
          rows={3}
          className={textareaClass}
        />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-medium text-neutral-500">次週重点</h3>
        <textarea
          value={nextWeekFocus}
          onChange={(e) => setNextWeekFocus(e.target.value)}
          rows={3}
          className={textareaClass}
        />
      </div>
      <p aria-live="polite" className="text-center text-xs text-neutral-400">
        {saveStatus === 'pending' ? '保存中…' : saveStatus === 'saved' ? '保存済み' : ' '}
      </p>
    </div>
  )
}
