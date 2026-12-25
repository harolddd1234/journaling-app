import type { HabitRecord, HabitResultStatus, StoryEntry } from '@/db/types'
import type { InputItem } from './healthLog'

// Text in the closed headers of the daily page's sections (spec 更新履歴
// 2026-12-25「閉じた見出しの要約」).

/** "7/12 入力済み", '未入力', '✓ 入力済み'; null when there is nothing to count. */
export function progressSummary(items: readonly InputItem[]): string | null {
  const total = items.length
  if (total === 0) return null
  const entered = items.filter((i) => i.entered).length
  if (entered === 0) return '未入力'
  if (entered === total) return '✓ 入力済み'
  return `${entered}/${total} 入力済み`
}

/** "出来事 3件・追記あり", "出来事 1件", "追記あり" or '未入力'. */
export function storySummary(entries: readonly StoryEntry[]): string {
  const events = entries.filter((e) => e.structured !== undefined).length
  const hasPlain = entries.some((e) => e.structured === undefined && e.text.trim() !== '')
  const parts: string[] = []
  if (events > 0) parts.push(`出来事 ${events}件`)
  if (hasPlain) parts.push('追記あり')
  return parts.length > 0 ? parts.join('・') : '未入力'
}

/** Habits shown on the daily page: active and within the tracker limit. */
export function shownHabits(habits: readonly HabitRecord[], limit: number): HabitRecord[] {
  return habits.filter((h) => h.active && h.sortOrder < limit)
}

export function habitDataField(habitId: string): string {
  return `habit-${habitId}`
}

export function habitSummaryItems(
  habits: readonly HabitRecord[],
  statusByHabitId: ReadonlyMap<string, HabitResultStatus>,
): InputItem[] {
  return habits.map((h) => ({ id: habitDataField(h.habitId), entered: statusByHabitId.has(h.habitId) }))
}
