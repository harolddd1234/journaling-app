import { describe, expect, it } from 'vitest'
import type { StoryEntry } from '@/db/types'
import { decideRemote, diffContent, mergeStoryEntries, pendingDiff, toDailyContent } from './dailyPageDiff'
import { sameValue } from './sameValue'

const e = (id: string, text = id): StoryEntry => ({ id, text })

describe('sameValue', () => {
  it('ignores key order and undefined properties', () => {
    expect(sameValue({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true)
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true)
    expect(sameValue([1, 2], [2, 1])).toBe(false)
    expect(sameValue({ a: [] }, { a: {} })).toBe(false)
  })
})

describe('toDailyContent / diffContent', () => {
  it('does not count the save shaping as a change (trim, caffeine rule, empty customFlags, sync fields)', () => {
    const screen = toDailyContent({
      highlight: 'abc ',
      caffeineAmount: 0,
      caffeineLastTimeBand: 'night',
      customFlags: [null, null, null, null, null],
    })
    const stored = toDailyContent({
      date: '2026-12-01',
      highlight: 'abc',
      storyEntries: [],
      caffeineAmount: 0,
      updatedAt: 'x',
      owner: 'me@example.invalid',
      realmId: 'rlm',
      $ts: 1,
    })
    expect(diffContent(stored, screen)).toEqual({})
  })

  it('reads a partial row (no highlight / storyEntries) as empty values', () => {
    expect(toDailyContent({ moodScore: 3 })).toMatchObject({ highlight: '', storyEntries: [], moodScore: 3 })
    expect(toDailyContent(undefined)).toMatchObject({ highlight: '', storyEntries: [] })
  })

  it('lists only the changed fields, with undefined meaning "clear"', () => {
    const base = toDailyContent({ highlight: 'a', moodScore: 3, bedTime: '23:00' })
    const next = toDailyContent({ highlight: 'a', moodScore: 4 })
    const diff = diffContent(base, next)
    expect(Object.keys(diff).sort()).toEqual(['bedTime', 'moodScore'])
    expect(diff.moodScore).toBe(4)
    expect(diff.bedTime).toBeUndefined()
  })
})

describe('pendingDiff', () => {
  it('ignores untouched carried-over times, so opening a page saves nothing', () => {
    const base = toDailyContent(undefined)
    const state = toDailyContent({ highlight: '', bedTime: '23:00', wakeTime: '07:00' })
    expect(pendingDiff(base, state, new Set(['bedTime', 'wakeTime']))).toEqual({})
    expect(Object.keys(pendingDiff(base, state, new Set(['wakeTime'])))).toEqual(['bedTime'])
  })
})

describe('mergeStoryEntries', () => {
  it('keeps an entry another device added while this screen added its own', () => {
    expect(mergeStoryEntries([e('a')], [e('a'), e('mine')], [e('a'), e('theirs')])).toEqual([
      e('a'),
      e('theirs'),
      e('mine'),
    ])
  })

  it('applies this screen\'s edits and deletes, leaving untouched entries as the DB has them', () => {
    const merged = mergeStoryEntries(
      [e('a'), e('b'), e('c')],
      [e('a', 'edited'), e('c')],
      [e('a'), e('b'), e('c', 'edited elsewhere')],
    )
    expect(merged).toEqual([e('a', 'edited'), e('c', 'edited elsewhere')])
  })

  it('keeps an entry edited here even if another device deleted it', () => {
    expect(mergeStoryEntries([e('a')], [e('a', 'edited')], [])).toEqual([e('a', 'edited')])
    // ...but an untouched one stays deleted.
    expect(mergeStoryEntries([e('a')], [e('a')], [])).toEqual([])
  })
})

describe('decideRemote', () => {
  const base = toDailyContent({ highlight: 'a' })
  it('ignores our own save coming back', () => {
    expect(decideRemote(base, toDailyContent({ highlight: 'a', updatedAt: 'later', owner: 'x' }), false)).toBe('ignore')
  })
  it('reloads when not editing, waits when editing', () => {
    const changed = toDailyContent({ highlight: 'a', moodScore: 2 })
    expect(decideRemote(base, changed, false)).toBe('reload')
    expect(decideRemote(base, changed, true)).toBe('defer')
  })
})
