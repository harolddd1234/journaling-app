import { addDays, daysInMonth, weekdayLabel } from './date'
import type { DailyContent } from './dailyPageDiff'
import { isHealthLogEmpty } from './healthLog'
import { inPeriodLineFor, type ReviewSpan, type RoughPeriod } from './roughPeriods'

// 月次ページの記録の印 (spec 更新履歴 2026-12-29「◎ 月次ページの記録の印」).
// Pure: the 7-day marks and the 記録カレンダー both call recordMarkFor, so the
// two always agree. Not the 「記録済」 of the launch jump and the banner
// (getLastRecordedDate, highlight only), which stays as it was.

/** What a day's page holds, for the marks. */
export type DayContentKind = 'filled' | 'highlightOnly' | 'none'

export type RecordMark = 'rough' | 'filled' | 'highlightOnly' | 'reviewed' | 'none' | 'future'

export const RECORD_MARK_LABEL: Record<Exclude<RecordMark, 'future'>, string> = {
  rough: '不調だった日',
  filled: '記録あり',
  highlightOnly: 'ひとことのみ',
  reviewed: '振り返り済み',
  none: '記録なし',
}

/**
 * From the storage form (toDailyContent). 「記録あり」 = a story entry or any
 * 体調ログ field except 就寝・起床: those come prefilled from the day before
 * and are saved along with the first other input, so a saved value doesn't
 * say the user entered it (senior engineer review). roughDay doesn't count.
 */
export function dayContentKind(c: DailyContent): DayContentKind {
  if (c.storyEntries.length > 0) return 'filled'
  if (!isHealthLogEmpty({ ...c, bedTime: undefined, wakeTime: undefined })) return 'filled'
  return c.highlight !== '' ? 'highlightOnly' : 'none'
}

/**
 * First match wins: future → 不調だった日 (a period day no review covers; not
 * today, which is judged by its content like the card that shows the day
 * after) → 記録あり → ひとことのみ → 振り返り済み → 記録なし. The period part
 * is the daily page's own line (inPeriodLineFor), so the two screens agree.
 */
export function recordMarkFor(
  date: string,
  today: string,
  kind: DayContentKind,
  periods: readonly RoughPeriod[],
  reviews: readonly ReviewSpan[],
): RecordMark {
  if (date > today) return 'future'
  const line = inPeriodLineFor(date, periods, reviews)
  if (line?.kind === 'open' && date !== today) return 'rough'
  if (kind !== 'none') return kind
  if (line?.kind === 'reviewed') return 'reviewed'
  return 'none'
}

/** The last `n` days, today last (the 7-day marks). */
export function recentDays(today: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)))
}

/** The month's days, after one null per empty cell before the 1st (Monday-first rows). */
export function monthGridMondayFirst(monthId: string): (string | null)[] {
  const days = daysInMonth(monthId)
  const [y, m] = monthId.split('-').map(Number)
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  return [...Array.from({ length: lead }, () => null), ...days]
}

/** "12月29日（火） 記録あり", what a screen reader says for a mark. */
export function markAriaLabel(date: string, mark: RecordMark): string {
  const day = `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日（${weekdayLabel(date)}）`
  return mark === 'future' ? day : `${day} ${RECORD_MARK_LABEL[mark]}`
}
