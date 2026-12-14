import type { ReadingNoteRecord } from '@/db/types'

// 読書メモ (spec ◎読書メモ, 更新履歴 2026-12-14). Pure rules shared by the
// input screen, the save path, the import and the report.

export const PROGRESS_OPTIONS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const
export const PROGRESS_START = 10
export const PROGRESS_DONE = 100

/** Any number -> 10..100 in steps of 10 (rounded). Non-numbers -> the start value. */
export function normalizeProgress(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return PROGRESS_START
  const r = Math.round(v / 10) * 10
  return Math.min(PROGRESS_DONE, Math.max(PROGRESS_START, r))
}

export interface ProgressState {
  progress: number
  finishedDate: string | undefined
}

/**
 * finishedDate exists only at 100%. Reaching 100 stamps `today` unless a
 * date is already there (or `remembered`, the date this screen saw before the
 * user stepped below 100: a 100→90→100 slip keeps the original day).
 */
export function applyProgress(
  progress: number,
  current: string | undefined,
  today: string,
  remembered?: string,
): ProgressState {
  const p = normalizeProgress(progress)
  if (p < PROGRESS_DONE) return { progress: p, finishedDate: undefined }
  return { progress: p, finishedDate: current ?? remembered ?? today }
}

/** Trimmed text, or undefined when empty (optional fields aren't stored empty). */
export function optionalText(v: string | undefined): string | undefined {
  if (v === undefined) return undefined
  const t = v.trim()
  return t === '' ? undefined : t
}

// --- list ---------------------------------------------------------------------

export type ReadingSort = 'updated' | 'title' | 'author' | 'genre' | 'progress'

export const READING_SORT_OPTIONS: readonly { value: ReadingSort; label: string }[] = [
  { value: 'updated', label: '更新順' },
  { value: 'title', label: 'タイトル' },
  { value: 'author', label: '著者' },
  { value: 'genre', label: 'ジャンル' },
  { value: 'progress', label: '読了率' },
]

const collator = new Intl.Collator('ja')

function byUpdatedDesc(a: ReadingNoteRecord, b: ReadingNoteRecord): number {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

// Empty values go last; ties fall back to the update order.
function byText(get: (n: ReadingNoteRecord) => string | undefined) {
  return (a: ReadingNoteRecord, b: ReadingNoteRecord): number => {
    const x = get(a)?.trim() ?? ''
    const y = get(b)?.trim() ?? ''
    if (x === '' && y !== '') return 1
    if (y === '' && x !== '') return -1
    return collator.compare(x, y) || byUpdatedDesc(a, b)
  }
}

export function sortReadingNotes(notes: readonly ReadingNoteRecord[], sort: ReadingSort): ReadingNoteRecord[] {
  const out = [...notes]
  switch (sort) {
    case 'updated':
      return out.sort(byUpdatedDesc)
    case 'title':
      return out.sort(byText((n) => n.title))
    case 'author':
      return out.sort(byText((n) => n.author))
    case 'genre':
      return out.sort(byText((n) => n.genre))
    case 'progress':
      return out.sort((a, b) => b.progress - a.progress || byUpdatedDesc(a, b))
  }
}

/** Genres used so far, most used first (ties in あいうえお order), for the chips. */
export function usedGenres(notes: readonly ReadingNoteRecord[]): string[] {
  const counts = new Map<string, number>()
  for (const n of notes) {
    const g = n.genre?.trim()
    if (g) counts.set(g, (counts.get(g) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0])).map(([g]) => g)
}

/** 「読了 11/30」, with the year when it isn't this year. 「読了」 when the date is unknown. */
export function finishedLabel(finishedDate: string | undefined, thisYear: number): string {
  if (!finishedDate) return '読了'
  const [y, m, d] = finishedDate.split('-').map(Number)
  return y === thisYear ? `読了 ${m}/${d}` : `読了 ${y}/${m}/${d}`
}

// --- report -------------------------------------------------------------------

export interface ReadingReport {
  year: number
  /** Finished in `year`. */
  finished: number
  /** Per month of `year`, index 0 = January. */
  byMonth: number[]
  /** finished / months elapsed (this year) or 12 (past years). */
  monthlyAverage: number
  /** Finished in `year` per genre (「未設定」 for none), most first. */
  byGenre: { genre: string; count: number }[]
  /** Currently reading (below 100%), regardless of year. */
  reading: number
  /** Every finished book, unknown dates included. */
  finishedAllTime: number
  /** Years selectable: from the first finished year to this year. */
  firstYear: number
}

export const NO_GENRE_LABEL = '未設定'

export function isFinished(n: ReadingNoteRecord): boolean {
  return n.progress >= PROGRESS_DONE
}

export function buildReadingReport(notes: readonly ReadingNoteRecord[], year: number, today: string): ReadingReport {
  const [thisYear, thisMonth] = today.split('-').map(Number)
  const byMonth = Array.from({ length: 12 }, () => 0)
  const genres = new Map<string, number>()
  let finished = 0
  let finishedAllTime = 0
  let reading = 0
  let firstYear = thisYear
  for (const n of notes) {
    if (!isFinished(n)) {
      reading++
      continue
    }
    finishedAllTime++
    if (!n.finishedDate) continue
    const [y, m] = n.finishedDate.split('-').map(Number)
    if (y < firstYear) firstYear = y
    if (y !== year) continue
    finished++
    byMonth[m - 1]++
    const g = n.genre?.trim() || NO_GENRE_LABEL
    genres.set(g, (genres.get(g) ?? 0) + 1)
  }
  const months = year === thisYear ? thisMonth : year > thisYear ? 0 : 12
  const byGenre = [...genres.entries()]
    .map(([genre, count]) => ({ genre, count }))
    // 「未設定」 always last.
    .sort(
      (a, b) =>
        Number(a.genre === NO_GENRE_LABEL) - Number(b.genre === NO_GENRE_LABEL) ||
        b.count - a.count ||
        collator.compare(a.genre, b.genre),
    )
  return {
    year,
    finished,
    byMonth,
    monthlyAverage: months > 0 ? finished / months : 0,
    byGenre,
    reading,
    finishedAllTime,
    firstYear,
  }
}
