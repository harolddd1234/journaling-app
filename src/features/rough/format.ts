import { WEEKDAY_LABELS, weekdayOf } from '@/lib/schedule'

export function weekdayLabel(date: string): string {
  return WEEKDAY_LABELS[weekdayOf(date)]
}

/** 「12/17（水）」 */
export function dayLabel(date: string): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}（${weekdayLabel(date)}）`
}
