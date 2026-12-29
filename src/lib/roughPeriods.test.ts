import { describe, expect, it } from 'vitest'
import {
  allUncoveredChunks,
  cardChunksFor,
  computeRoughPeriods,
  formatSpan,
  inPeriodLineFor,
  neighborReviews,
  overlappingReview,
  uncoveredChunks,
  type PageMark,
  type ReviewSpan,
} from './roughPeriods'

// Spec 更新履歴 2026-12-29「不調期間」「済んでいるか」「カード」.
const n = (date: string): PageMark => ({ date, rough: false })
const r = (date: string): PageMark => ({ date, rough: true })
const review = (id: string, periodStart: string, periodEnd: string): ReviewSpan => ({ id, periodStart, periodEnd })

describe('computeRoughPeriods', () => {
  it('joins 不調日モード days with the page-less days next to them, whatever their number', () => {
    // 12/16 normal, 12/17 no page, 12/18 rough, 12/19 normal (the spec example).
    const pages = [n('2026-12-16'), r('2026-12-18'), n('2026-12-19')]
    expect(computeRoughPeriods(pages, null, '2026-12-20')).toEqual([{ start: '2026-12-17', end: '2026-12-18', hasRough: true }])
    // One rough day with 3 page-less days before it: all one period.
    const longer = [n('2026-12-10'), r('2026-12-14'), n('2026-12-15')]
    expect(computeRoughPeriods(longer, null, '2026-12-16')).toEqual([{ start: '2026-12-11', end: '2026-12-14', hasRough: true }])
  })

  it('counts page-less days alone from 2 days, and only from gapSince', () => {
    const pages = [n('2026-12-01'), n('2026-12-03'), n('2026-12-06'), n('2026-12-10')]
    // 12/02 (1 day) no; 12/04-05 yes; 12/07-09 yes.
    expect(computeRoughPeriods(pages, null, '2026-12-11').map((p) => [p.start, p.end])).toEqual([
      ['2026-12-04', '2026-12-05'],
      ['2026-12-07', '2026-12-09'],
    ])
    // From 12/08 on, only 12/08-09 is left of the last run; 12/04-05 is before.
    expect(computeRoughPeriods(pages, '2026-12-08', '2026-12-11').map((p) => [p.start, p.end])).toEqual([
      ['2026-12-08', '2026-12-09'],
    ])
    // A run with a rough day ignores gapSince.
    expect(computeRoughPeriods([n('2026-12-01'), r('2026-12-03'), n('2026-12-04')], '2026-12-20', '2026-12-21')).toEqual([
      { start: '2026-12-02', end: '2026-12-03', hasRough: true },
    ])
  })

  it('never reaches before the first page', () => {
    expect(computeRoughPeriods([r('2026-08-01'), n('2026-08-02')], null, '2026-08-03')).toEqual([
      { start: '2026-08-01', end: '2026-08-01', hasRough: true },
    ])
  })

  it('treats today as still going: empty today closes the period, a rough today joins it', () => {
    const pages = [n('2026-12-16')]
    // 12/17-18 page-less, today 12/19 empty: the period ends yesterday.
    expect(computeRoughPeriods(pages, null, '2026-12-19')).toEqual([{ start: '2026-12-17', end: '2026-12-18', hasRough: false }])
    // Only yesterday page-less (1 day) is not a period yet.
    expect(computeRoughPeriods(pages, null, '2026-12-18')).toEqual([])
    expect(computeRoughPeriods([...pages, r('2026-12-19')], null, '2026-12-19')).toEqual([
      { start: '2026-12-17', end: '2026-12-19', hasRough: true },
    ])
  })

  it('ignores pages after today', () => {
    expect(computeRoughPeriods([n('2026-12-01'), n('2026-12-30')], null, '2026-12-02')).toEqual([])
  })
})

describe('coverage and cards', () => {
  const periods = [{ start: '2026-12-15', end: '2026-12-19', hasRough: true }]

  it('splits a period into the chunks no review covers', () => {
    expect(uncoveredChunks(periods[0], [review('a', '2026-12-17', '2026-12-17')])).toEqual([
      { start: '2026-12-15', end: '2026-12-16' },
      { start: '2026-12-18', end: '2026-12-19' },
    ])
    expect(uncoveredChunks(periods[0], [review('a', '2026-12-14', '2026-12-20')])).toEqual([])
  })

  it('tolerates overlapping reviews (a sync can make them)', () => {
    const reviews = [review('a', '2026-12-15', '2026-12-17'), review('b', '2026-12-16', '2026-12-19')]
    expect(uncoveredChunks(periods[0], reviews)).toEqual([])
    const line = inPeriodLineFor('2026-12-16', periods, reviews)
    expect(line).toEqual({ kind: 'reviewed', review: reviews[1] })
  })

  it('puts the card on the day after the period, with every unreviewed chunk', () => {
    const reviews = [review('a', '2026-12-17', '2026-12-17')]
    expect(cardChunksFor('2026-12-20', periods, reviews)).toHaveLength(2)
    expect(cardChunksFor('2026-12-21', periods, reviews)).toEqual([])
    expect(cardChunksFor('2026-12-20', periods, [review('b', '2026-12-15', '2026-12-19')])).toEqual([])
  })

  it('gives a day inside a period its line', () => {
    expect(inPeriodLineFor('2026-12-16', periods, [])).toEqual({ kind: 'open', chunk: { start: '2026-12-15', end: '2026-12-19' } })
    expect(inPeriodLineFor('2026-12-20', periods, [])).toBeNull()
  })

  it('lists unreviewed chunks newest period first', () => {
    const two = [{ start: '2026-12-01', end: '2026-12-02', hasRough: false }, ...periods]
    expect(allUncoveredChunks(two, []).map((c) => c.start)).toEqual(['2026-12-15', '2026-12-01'])
  })
})

describe('neighbors and overlap', () => {
  const reviews = [review('before', '2026-12-15', '2026-12-15'), review('after', '2026-12-17', '2026-12-18')]

  it('finds the reviews right before and after a chunk', () => {
    expect(neighborReviews({ start: '2026-12-16', end: '2026-12-16' }, reviews)).toEqual({ before: reviews[0], after: reviews[1] })
    expect(neighborReviews({ start: '2026-12-20', end: '2026-12-21' }, reviews)).toEqual({ before: undefined, after: undefined })
  })

  it('finds an overlapping review, its own id excluded', () => {
    expect(overlappingReview({ start: '2026-12-16', end: '2026-12-17' }, null, reviews)?.id).toBe('after')
    expect(overlappingReview({ start: '2026-12-16', end: '2026-12-18' }, 'after', reviews)).toBeUndefined()
    expect(overlappingReview({ start: '2026-12-16', end: '2026-12-16' }, null, reviews)).toBeUndefined()
  })
})

describe('formatSpan', () => {
  it('shows the year only when it is not this year', () => {
    expect(formatSpan({ start: '2026-12-17', end: '2026-12-18' }, '2026-12-20')).toBe('12/17〜12/18')
    expect(formatSpan({ start: '2026-12-17', end: '2026-12-17' }, '2026-12-20')).toBe('12/17')
    expect(formatSpan({ start: '2026-12-30', end: '2027-01-02' }, '2027-01-03')).toBe('2026/12/30〜1/2')
  })
})
