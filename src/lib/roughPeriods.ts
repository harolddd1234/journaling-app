import { addDays } from './date'

// 不調期間 (spec 更新履歴 2026-12-29「不調期間」「済んでいるか」). Pure: the
// caller passes every non-empty daily page, every review, the feature's start
// date (null = no limit, the demo) and today.

/** A non-empty daily page: whether it was recorded in 不調日モード. */
export interface PageMark {
  date: string
  rough: boolean
}

export interface ReviewSpan {
  id: string
  periodStart: string
  periodEnd: string
}

export interface DateSpan {
  start: string
  end: string
}

export interface RoughPeriod extends DateSpan {
  hasRough: boolean
}

/** Page-less runs (no 不調日モード day) count from this many days. */
export const GAP_MIN_DAYS = 2

export function spanDays(s: DateSpan): string[] {
  const out: string[] = []
  for (let d = s.start; d <= s.end; d = addDays(d, 1)) out.push(d)
  return out
}

/**
 * Runs of 不調日モード days and page-less days between the first page and
 * yesterday. Today is "still going": it joins a period only when recorded in
 * 不調日モード, otherwise it closes the period before it.
 * - a run holding a 不調日モード day is a period whatever its dates or length
 * - a run of page-less days only counts from `gapSince`, and from GAP_MIN_DAYS days
 */
export function computeRoughPeriods(pages: readonly PageMark[], gapSince: string | null, today: string): RoughPeriod[] {
  const byDate = new Map<string, boolean>()
  let first: string | null = null
  for (const p of pages) {
    if (p.date > today) continue
    byDate.set(p.date, p.rough)
    if (first === null || p.date < first) first = p.date
  }
  if (first === null) return []
  const out: RoughPeriod[] = []
  let run: string[] = []
  let runRough = false
  const close = () => {
    if (run.length > 0) {
      if (runRough) {
        out.push({ start: run[0], end: run[run.length - 1], hasRough: true })
      } else {
        const counted = gapSince === null ? run : run.filter((d) => d >= gapSince)
        if (counted.length >= GAP_MIN_DAYS) out.push({ start: counted[0], end: counted[counted.length - 1], hasRough: false })
      }
    }
    run = []
    runRough = false
  }
  for (let d = first; d <= today; d = addDays(d, 1)) {
    const rough = byDate.get(d)
    if (rough === true) {
      run.push(d)
      runRough = true
    } else if (rough === undefined && d !== today) {
      run.push(d)
    } else {
      close()
    }
  }
  close()
  return out
}

export function isCovered(date: string, reviews: readonly ReviewSpan[]): boolean {
  return reviews.some((r) => r.periodStart <= date && date <= r.periodEnd)
}

/** The reviews covering this day (several only after a sync overlap). */
export function reviewsCovering(date: string, reviews: readonly ReviewSpan[]): ReviewSpan[] {
  return reviews.filter((r) => r.periodStart <= date && date <= r.periodEnd)
}

/** The period's days no review covers yet, as contiguous chunks, oldest first. */
export function uncoveredChunks(period: DateSpan, reviews: readonly ReviewSpan[]): DateSpan[] {
  const out: DateSpan[] = []
  let cur: DateSpan | null = null
  for (const d of spanDays(period)) {
    if (isCovered(d, reviews)) {
      if (cur) out.push(cur)
      cur = null
    } else if (cur) {
      cur.end = d
    } else {
      cur = { start: d, end: d }
    }
  }
  if (cur) out.push(cur)
  return out
}

/** Every unreviewed chunk of every period, newest period first (for the list). */
export function allUncoveredChunks(periods: readonly RoughPeriod[], reviews: readonly ReviewSpan[]): DateSpan[] {
  return [...periods]
    .sort((a, b) => (a.start < b.start ? 1 : -1))
    .flatMap((p) => uncoveredChunks(p, reviews))
}

/** The card on `date`'s page: the unreviewed chunks of the period that ended the day before. */
export function cardChunksFor(date: string, periods: readonly RoughPeriod[], reviews: readonly ReviewSpan[]): DateSpan[] {
  const yesterday = addDays(date, -1)
  const p = periods.find((x) => x.end === yesterday)
  return p ? uncoveredChunks(p, reviews) : []
}

export function periodContaining(date: string, periods: readonly RoughPeriod[]): RoughPeriod | undefined {
  return periods.find((p) => p.start <= date && date <= p.end)
}

/** The line on a day inside a period: its review (newest if several), or the unreviewed chunk holding it. */
export type InPeriodLine = { kind: 'reviewed'; review: ReviewSpan } | { kind: 'open'; chunk: DateSpan }

export function inPeriodLineFor(date: string, periods: readonly RoughPeriod[], reviews: readonly ReviewSpan[]): InPeriodLine | null {
  const covering = reviewsCovering(date, reviews)
  if (covering.length > 0) {
    const review = [...covering].sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1))[0]
    return { kind: 'reviewed', review }
  }
  const p = periodContaining(date, periods)
  if (!p) return null
  const chunk = uncoveredChunks(p, reviews).find((c) => c.start <= date && date <= c.end)
  return chunk ? { kind: 'open', chunk } : null
}

/** Reviews right before / right after the chunk (the 「含める」 choices). */
export function neighborReviews(chunk: DateSpan, reviews: readonly ReviewSpan[]): { before?: ReviewSpan; after?: ReviewSpan } {
  const dayBefore = addDays(chunk.start, -1)
  const dayAfter = addDays(chunk.end, 1)
  return {
    before: reviews.find((r) => r.periodEnd === dayBefore),
    after: reviews.find((r) => r.periodStart === dayAfter),
  }
}

export function spansOverlap(a: DateSpan, b: DateSpan): boolean {
  return a.start <= b.end && b.start <= a.end
}

/** A review this span would overlap (its own id excluded). */
export function overlappingReview(span: DateSpan, selfId: string | null, reviews: readonly ReviewSpan[]): ReviewSpan | undefined {
  return reviews.find((r) => r.id !== selfId && spansOverlap(span, { start: r.periodStart, end: r.periodEnd }))
}

/** 「12/17〜12/18」 / 「12/17」; the year only when it isn't this year. */
export function formatSpan(span: DateSpan, today: string): string {
  const year = today.slice(0, 4)
  const one = (d: string) => {
    const md = `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
    return d.slice(0, 4) === year ? md : `${d.slice(0, 4)}/${md}`
  }
  return span.start === span.end ? one(span.start) : `${one(span.start)}〜${one(span.end)}`
}
