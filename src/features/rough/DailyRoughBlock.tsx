import { useState } from 'react'
import { useRoughPeriods } from '@/hooks/useRoughPeriods'
import { roughDaySummary } from '@/lib/roughDay'
import { cardChunksFor, formatSpan, inPeriodLineFor } from '@/lib/roughPeriods'
import type { ReviewTarget } from './RecoveryReviewPage'

interface DailyRoughBlockProps {
  date: string
  onOpenRough: () => void
  onOpenReview: (target: ReviewTarget) => void
  /** Just came back from saving a review: 「振り返りを保存しました」 for 2 seconds. */
  savedFlash: boolean
}

/**
 * The daily page's top (spec 更新履歴 2026-12-29「カード」「日次ページの入り口」
 * 「期間の中の日のページ」): the 振り返り card, the 不調日モード button or its
 * summary, and the line of a day inside a period. Rendered with key={date}, so
 * 「あとで」 only lasts while this day is shown.
 */
export function DailyRoughBlock({ date, onOpenRough, onOpenReview, savedFlash }: DailyRoughBlockProps) {
  const state = useRoughPeriods()
  const [later, setLater] = useState(false)
  if (!state) return null
  const { today, periods, reviews, days } = state
  const isFuture = date > today
  const chunks = later ? [] : cardChunksFor(date, periods, reviews)
  const brief = days.get(date)
  const line = inPeriodLineFor(date, periods, reviews)

  return (
    <div className="space-y-2">
      {savedFlash && (
        <p aria-live="polite" className="text-sm text-neutral-500">
          振り返りを保存しました
        </p>
      )}

      {chunks.length > 0 && (
        <div className="space-y-1 rounded border border-neutral-300 bg-neutral-50 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900">
          {chunks.map((c) => (
            <div key={`${c.start}:${c.end}`} className="flex items-center justify-between gap-2">
              <p className="text-sm">{formatSpan(c, today)} をふり返ってみませんか</p>
              <button
                type="button"
                onClick={() => onOpenReview({ kind: 'new', chunk: c })}
                className="min-h-11 shrink-0 rounded border border-neutral-400 px-3 text-sm dark:border-neutral-500"
              >
                振り返る
              </button>
            </div>
          ))}
          <div className="flex justify-end">
            <button type="button" onClick={() => setLater(true)} className="min-h-11 px-2 text-sm text-neutral-500">
              あとで
            </button>
          </div>
        </div>
      )}

      {!isFuture &&
        (brief?.roughDay ? (
          <button
            type="button"
            onClick={onOpenRough}
            className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm"
          >
            <span>
              不調日モード: {roughDaySummary(brief.roughDay, brief.morningCondition) || '記録あり'}
            </span>
            <span className="shrink-0 text-neutral-500 underline underline-offset-4">編集</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenRough}
            className="min-h-11 rounded border border-neutral-300 px-3 text-sm text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
          >
            不調日モードで記録
          </button>
        ))}

      {line && (
        <button
          type="button"
          onClick={() =>
            onOpenReview(line.kind === 'reviewed' ? { kind: 'edit', id: line.review.id } : { kind: 'new', chunk: line.chunk })
          }
          className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm text-neutral-500"
        >
          <span>
            {line.kind === 'reviewed'
              ? `${formatSpan({ start: line.review.periodStart, end: line.review.periodEnd }, today)} の振り返り`
              : `${formatSpan(line.chunk, today)} をふり返る`}
          </span>
          <span className="shrink-0 underline underline-offset-4">{line.kind === 'reviewed' ? '開く' : '書く'}</span>
        </button>
      )}
    </div>
  )
}
