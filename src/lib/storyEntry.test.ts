import { describe, expect, it } from 'vitest'
import type { StoryEntry, StoryStructured } from '@/db/types'
import {
  applyDraft,
  defaultTimeSlot,
  draftFromEntry,
  draftLeaveAction,
  draftMatchesEntry,
  formatRatingsShort,
  formatStoryText,
  isDraftCommittable,
  isDraftEmpty,
  newDraft,
  normalizeStoryEntries,
  STORY_MARK,
  type StoryDraft,
} from './storyEntry'

function at(h: number, m = 0): Date {
  return new Date(2026, 10, 30, h, m)
}
const TODAY = '2026-11-30'

describe('defaultTimeSlot', () => {
  it('maps the clock on today (start inclusive, end exclusive)', () => {
    expect(defaultTimeSlot(TODAY, at(0))).toBe('evening')
    expect(defaultTimeSlot(TODAY, at(4, 59))).toBe('evening')
    expect(defaultTimeSlot(TODAY, at(5))).toBe('morning')
    expect(defaultTimeSlot(TODAY, at(8, 59))).toBe('morning')
    expect(defaultTimeSlot(TODAY, at(9))).toBe('forenoon')
    expect(defaultTimeSlot(TODAY, at(12))).toBe('afternoon')
    expect(defaultTimeSlot(TODAY, at(16, 59))).toBe('afternoon')
    expect(defaultTimeSlot(TODAY, at(17))).toBe('evening')
    expect(defaultTimeSlot(TODAY, at(23, 59))).toBe('evening')
  })

  it("uses 'other' on any other day", () => {
    expect(defaultTimeSlot('2026-11-29', at(14))).toBe('other')
    expect(defaultTimeSlot('2026-12-01', at(14))).toBe('other')
  })
})

const S: StoryStructured = {
  timeSlot: 'afternoon',
  ratings: { headache: 1, focus: 2, sleepiness: 4 },
  event: '会議中に眠かった',
  insight: '昼食が多かったせい？',
  createdAt: 'c',
  updatedAt: 'u',
}

describe('formatStoryText', () => {
  it('builds heading, ratings in display order, and labelled sections', () => {
    expect(formatStoryText(S)).toBe(
      `${STORY_MARK}午後\n集中2（低め）・眠気4（かなり眠い）・頭痛1（なし）\n【出来事】\n会議中に眠かった\n【気づき】\n昼食が多かったせい？`,
    )
  })

  it('omits the ratings line and an empty insight, and names other', () => {
    expect(formatStoryText({ ...S, timeSlot: 'other', otherLabel: '通院', ratings: {}, insight: undefined })).toBe(
      `${STORY_MARK}通院\n【出来事】\n会議中に眠かった`,
    )
    expect(formatStoryText({ ...S, timeSlot: 'other', ratings: {} }).split('\n')[0]).toBe(`${STORY_MARK}その他`)
  })
})

describe('normalizeStoryEntries', () => {
  it('accepts strings, objects and a mix; trims and drops empty plain texts', () => {
    const { entries, stats } = normalizeStoryEntries([' a ', '', { id: 'k', text: 'b' }, { id: 'e', text: '  ' }])
    expect(entries.map((e) => e.text)).toEqual(['a', 'b'])
    expect(entries[1].id).toBe('k')
    expect(stats).toEqual({ dropped: 0, demoted: 0, reIssuedIds: 0 })
  })

  it('returns [] for a non-array', () => {
    expect(normalizeStoryEntries(undefined).entries).toEqual([])
    expect(normalizeStoryEntries('x').entries).toEqual([])
  })

  it('rebuilds the text of a structured entry and drops otherLabel off other', () => {
    const { entries } = normalizeStoryEntries([{ id: 'k', text: 'stale', structured: { ...S, otherLabel: 'x' } }])
    expect(entries[0].structured?.otherLabel).toBeUndefined()
    expect(entries[0].text).toBe(formatStoryText(S))
  })

  it('demotes broken structured data to a plain entry', () => {
    const { entries, stats } = normalizeStoryEntries([{ id: 'k', text: 't', structured: { ...S, event: ' ' } }])
    expect(entries).toEqual([{ id: 'k', text: 't' }])
    expect(stats.demoted).toBe(1)
  })
})

function draft(partial: Partial<StoryDraft> = {}): StoryDraft {
  return { ...newDraft(TODAY, at(14)), id: 'n1', ...partial }
}

describe('draft helpers', () => {
  it('needs a non-blank event to commit; empty ignores the default slot', () => {
    expect(isDraftCommittable(draft({ event: '  ' }))).toBe(false)
    expect(isDraftCommittable(draft({ event: 'x' }))).toBe(true)
    expect(isDraftEmpty(draft({ timeSlot: 'morning' }))).toBe(true)
    expect(isDraftEmpty(draft({ ratings: { mood: 3 } }))).toBe(false)
  })

  it('appends a new entry, then replaces it by id instead of duplicating', () => {
    const d = draft({ event: '出来事' })
    const once = applyDraft([], d, at(14))
    expect(once).toHaveLength(1)
    expect(once[0].structured?.createdAt).toBe(at(14).toISOString())
    const twice = applyDraft(once, { ...d, event: '直した' }, at(15))
    expect(twice).toHaveLength(1)
    expect(twice[0].structured?.event).toBe('直した')
    expect(twice[0].structured?.createdAt).toBe(at(14).toISOString())
    expect(twice[0].structured?.updatedAt).toBe(at(15).toISOString())
  })

  it('returns the same array when nothing would change', () => {
    const entries = applyDraft([], draft({ event: 'e' }), at(14))
    const edit = draftFromEntry(entries[0], TODAY)!
    expect(draftMatchesEntry(edit, entries[0])).toBe(true)
    expect(applyDraft(entries, edit, at(16))).toBe(entries)
    expect(applyDraft(entries, draft({ id: 'n2', event: ' ' }), at(16))).toBe(entries)
  })

  it('never resurrects a deleted entry from an edit draft', () => {
    const entries: StoryEntry[] = [{ id: 'p', text: 'plain' }]
    expect(applyDraft(entries, draft({ mode: 'edit', id: 'gone', event: 'e' }), at(14))).toBe(entries)
  })
})

describe('draftLeaveAction (spec 2026-12-25)', () => {
  const committed = applyDraft([], draft({ id: 'e1', event: '出来事', ratings: { mood: 3 } }), at(14))

  it('discards an untouched new form, even with only the time slot changed', () => {
    expect(draftLeaveAction(draft(), committed)).toBe('discard')
    expect(draftLeaveAction(draft({ timeSlot: 'morning' }), committed)).toBe('discard')
  })

  it("asks when a new form has something but no event (incl. only 'other' text)", () => {
    expect(draftLeaveAction(draft({ ratings: { focus: 2 } }), committed)).toBe('blocked')
    expect(draftLeaveAction(draft({ insight: 'なぜ' }), committed)).toBe('blocked')
    expect(draftLeaveAction(draft({ timeSlot: 'other', otherLabel: '通院' }), committed)).toBe('blocked')
  })

  it('commits a new form with an event', () => {
    expect(draftLeaveAction(draft({ event: 'x' }), committed)).toBe('commit')
  })

  it('discards an unchanged edit, commits a changed one, asks when its event was cleared', () => {
    const edit = draftFromEntry(committed[0], TODAY)!
    expect(draftLeaveAction(edit, committed)).toBe('discard')
    expect(draftLeaveAction({ ...edit, timeSlot: 'morning' }, committed)).toBe('commit')
    expect(draftLeaveAction({ ...edit, event: ' ' }, committed)).toBe('blocked')
  })

  it('judges by the id in the list, not mode (a new draft turned edit on hide)', () => {
    const turned = { ...draft({ id: 'e1', event: '出来事', ratings: { mood: 3 } }), mode: 'edit' as const }
    expect(draftLeaveAction(turned, committed)).toBe('discard')
    // A committed new draft still in mode 'new' is judged as an edit too.
    expect(draftLeaveAction(draft({ id: 'e1', event: '出来事', ratings: { mood: 3 } }), committed)).toBe('discard')
  })

  it('discards an edit whose entry was deleted meanwhile', () => {
    expect(draftLeaveAction(draft({ mode: 'edit', id: 'gone', event: 'e' }), committed)).toBe('discard')
  })
})

describe('formatRatingsShort', () => {
  it('lists answered ratings in field order, or empty', () => {
    expect(formatRatingsShort({ mood: 3, focus: 4 })).toBe('集中4・気分3')
    expect(formatRatingsShort({})).toBe('')
  })
})
