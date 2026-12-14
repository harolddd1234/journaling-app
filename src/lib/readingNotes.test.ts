import { describe, expect, it } from 'vitest'
import type { ReadingNoteRecord } from '@/db/types'
import {
  applyProgress,
  buildReadingReport,
  finishedLabel,
  normalizeProgress,
  sortReadingNotes,
  usedGenres,
} from './readingNotes'

function note(over: Partial<ReadingNoteRecord>): ReadingNoteRecord {
  return { id: 'x', title: 't', progress: 10, createdAt: '', updatedAt: '2026-01-01T00:00:00.000Z', ...over }
}

describe('normalizeProgress', () => {
  it.each([
    [10, 10],
    [100, 100],
    [0, 10],
    [-5, 10],
    [44, 40],
    [45, 50],
    [150, 100],
    [Number.NaN, 10],
    ['80', 10],
    [undefined, 10],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeProgress(input)).toBe(expected)
  })
})

describe('applyProgress', () => {
  it('stamps today on reaching 100 and clears below it', () => {
    expect(applyProgress(100, undefined, '2026-12-14')).toEqual({ progress: 100, finishedDate: '2026-12-14' })
    expect(applyProgress(90, '2026-12-01', '2026-12-14')).toEqual({ progress: 90, finishedDate: undefined })
  })

  it('keeps an existing date, else the remembered one (100→90→100 slip)', () => {
    expect(applyProgress(100, '2026-12-01', '2026-12-14')).toEqual({ progress: 100, finishedDate: '2026-12-01' })
    expect(applyProgress(100, undefined, '2026-12-14', '2026-12-01')).toEqual({
      progress: 100,
      finishedDate: '2026-12-01',
    })
  })
})

describe('sortReadingNotes', () => {
  const a = note({ id: 'a', title: 'いぬ', author: '佐藤', genre: '小説', progress: 30, updatedAt: '2026-01-03' })
  const b = note({ id: 'b', title: 'あり', genre: '歴史', progress: 100, updatedAt: '2026-01-01' })
  const c = note({ id: 'c', title: 'うみ', author: '阿部', genre: '小説', progress: 60, updatedAt: '2026-01-02' })
  const ids = (s: Parameters<typeof sortReadingNotes>[1]) => sortReadingNotes([a, b, c], s).map((n) => n.id)

  it('orders by each key, empty values last', () => {
    expect(ids('updated')).toEqual(['a', 'c', 'b'])
    expect(ids('title')).toEqual(['b', 'a', 'c'])
    // Kanji order follows the collator, not readings: only check empty-last.
    expect(ids('author').at(-1)).toBe('b')
    expect(ids('genre')).toEqual(['a', 'c', 'b'])
    expect(ids('progress')).toEqual(['b', 'c', 'a'])
  })
})

describe('usedGenres', () => {
  it('trims, dedupes, most used first', () => {
    const notes = [note({ genre: '歴史' }), note({ genre: ' 小説 ' }), note({ genre: '小説' }), note({ genre: '' }), note({})]
    expect(usedGenres(notes)).toEqual(['小説', '歴史'])
  })
})

describe('finishedLabel', () => {
  it('shows the year only outside this year', () => {
    expect(finishedLabel('2026-11-30', 2026)).toBe('読了 11/30')
    expect(finishedLabel('2025-11-30', 2026)).toBe('読了 2025/11/30')
    expect(finishedLabel(undefined, 2026)).toBe('読了')
  })
})

describe('buildReadingReport', () => {
  const notes = [
    note({ progress: 100, finishedDate: '2026-01-10', genre: '歴史' }),
    note({ progress: 100, finishedDate: '2026-03-05', genre: '歴史' }),
    note({ progress: 100, finishedDate: '2026-03-20' }),
    note({ progress: 100, finishedDate: '2025-07-01', genre: '小説' }),
    note({ progress: 100 }), // 読了日不明
    note({ progress: 40 }),
  ]

  it('counts this year by month and genre; average over elapsed months', () => {
    const r = buildReadingReport(notes, 2026, '2026-03-31')
    expect(r.finished).toBe(3)
    expect(r.byMonth.slice(0, 4)).toEqual([1, 0, 2, 0])
    expect(r.monthlyAverage).toBe(1)
    expect(r.byGenre).toEqual([
      { genre: '歴史', count: 2 },
      { genre: '未設定', count: 1 },
    ])
    expect(r.reading).toBe(1)
    expect(r.finishedAllTime).toBe(5)
    expect(r.firstYear).toBe(2025)
  })

  it('divides a past year by 12', () => {
    const r = buildReadingReport(notes, 2025, '2026-03-31')
    expect(r.finished).toBe(1)
    expect(r.monthlyAverage).toBe(1 / 12)
  })
})
