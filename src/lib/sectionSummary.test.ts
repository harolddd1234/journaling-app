import { describe, expect, it } from 'vitest'
import type { HabitRecord, StoryEntry } from '@/db/types'
import { habitSummaryItems, progressSummary, shownHabits, storySummary } from './sectionSummary'

describe('progressSummary', () => {
  it('says nothing / 未入力 / count / ✓', () => {
    expect(progressSummary([])).toBeNull()
    expect(progressSummary([{ id: 'a', entered: false }])).toBe('未入力')
    expect(
      progressSummary([
        { id: 'a', entered: true },
        { id: 'b', entered: false },
        { id: 'c', entered: true },
      ]),
    ).toBe('2/3 入力済み')
    expect(progressSummary([{ id: 'a', entered: true }])).toBe('✓ 入力済み')
  })
})

describe('storySummary', () => {
  const event: StoryEntry = {
    id: 'e',
    text: 't',
    structured: {
      timeSlot: 'morning',
      ratings: {},
      event: 'x',
      createdAt: '2026-12-25T00:00:00.000Z',
      updatedAt: '2026-12-25T00:00:00.000Z',
    },
  }
  it('counts events and notes plain text (blank plain entries ignored)', () => {
    expect(storySummary([])).toBe('未入力')
    expect(storySummary([{ id: 'p', text: '  ' }])).toBe('未入力')
    expect(storySummary([event, { ...event, id: 'e2' }])).toBe('出来事 2件')
    expect(storySummary([event, { id: 'p', text: 'メモ' }])).toBe('出来事 1件・追記あり')
    expect(storySummary([{ id: 'p', text: 'メモ' }])).toBe('追記あり')
  })
})

describe('habits', () => {
  const habit = (habitId: string, sortOrder: number, active = true): HabitRecord => ({
    habitId,
    sortOrder,
    name: habitId,
    category: '',
    attackCriteria: '',
    defenseCriteria: '',
    active,
  })

  it('shows active habits within the limit', () => {
    const shown = shownHabits([habit('a', 0), habit('b', 1, false), habit('c', 5)], 5)
    expect(shown.map((h) => h.habitId)).toEqual(['a'])
  })

  it('marks habits with a result as entered', () => {
    const items = habitSummaryItems([habit('a', 0), habit('b', 1)], new Map([['b', 'ATTACK' as const]]))
    expect(items).toEqual([
      { id: 'habit-a', entered: false },
      { id: 'habit-b', entered: true },
    ])
  })
})
