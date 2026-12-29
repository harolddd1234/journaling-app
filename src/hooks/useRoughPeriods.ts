import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/schema'
import type { RecoveryReviewRecord, RoughDay } from '@/db/types'
import { RECOVERY_GAP_SINCE } from '@/lib/constants'
import { isContentEmpty, toDailyContent } from '@/lib/dailyPageDiff'
import { todayStr } from '@/lib/date'
import { IS_DEMO } from '@/lib/demo'
import { dayContentKind, recordMarkFor, type DayContentKind, type RecordMark } from '@/lib/recordMarks'
import { computeRoughPeriods, type PageMark, type RoughPeriod } from '@/lib/roughPeriods'

/** What the 振り返り screens show of one day. */
export interface DayBrief {
  roughDay: RoughDay | undefined
  morningCondition: number | undefined
  highlight: string
  /** For the monthly marks (月次ページの記録の印, 2026-12-29). */
  content: DayContentKind
}

export interface RoughPeriodsState {
  today: string
  periods: RoughPeriod[]
  reviews: RecoveryReviewRecord[]
  days: Map<string, DayBrief>
}

// The demo starts with made-up periods of its own (demoData), whatever today is.
const GAP_SINCE = IS_DEMO ? null : RECOVERY_GAP_SINCE

/**
 * 不調期間 and reviews for the daily page, the 振り返り screens and the
 * monthly reminder (spec 更新履歴 2026-12-29). Reads every daily page (about
 * 365 rows a year) in one live query. Empty rows (possible after an import or
 * a sync) count as page-less days. undefined while loading.
 */
export function useRoughPeriods(): RoughPeriodsState | undefined {
  const [today, setToday] = useState(todayStr)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setToday(todayStr())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  const pages = useLiveQuery(() => db.dailyPages.toArray(), [])
  const reviews = useLiveQuery(() => db.recoveryReviews.toArray(), [])
  return useMemo(() => {
    if (pages === undefined || reviews === undefined) return undefined
    const marks: PageMark[] = []
    const days = new Map<string, DayBrief>()
    for (const p of pages) {
      const c = toDailyContent(p)
      if (isContentEmpty(c)) continue
      marks.push({ date: p.date, rough: c.roughDay !== undefined })
      days.set(p.date, {
        roughDay: c.roughDay,
        morningCondition: c.morningCondition,
        highlight: c.highlight,
        content: dayContentKind(c),
      })
    }
    return { today, periods: computeRoughPeriods(marks, GAP_SINCE, today), reviews, days }
  }, [pages, reviews, today])
}

/** The monthly mark of one day (月次ページの記録の印). Days without a page are 'none' content. */
export function recordMarkIn(state: RoughPeriodsState, date: string): RecordMark {
  const content = state.days.get(date)?.content ?? 'none'
  return recordMarkFor(date, state.today, content, state.periods, state.reviews)
}
