import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { countCustomFlagEntries, renameCustomFlag, shouldPromptWeeklyExport } from './appSettings'

describe('shouldPromptWeeklyExport', () => {
  it('prompts when lastExportPromptWeekKey is unset (never shown)', () => {
    expect(shouldPromptWeeklyExport({ lastExportPromptWeekKey: undefined }, '2026-W37')).toBe(true)
  })

  it('does not prompt again within the same week it was already shown', () => {
    expect(shouldPromptWeeklyExport({ lastExportPromptWeekKey: '2026-W37' }, '2026-W37')).toBe(false)
  })

  it('prompts again once the week has changed', () => {
    expect(shouldPromptWeeklyExport({ lastExportPromptWeekKey: '2026-W36' }, '2026-W37')).toBe(true)
  })
})

describe('customFlags slot count / clear (v11: empty slot = null)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()))
    const page = { highlight: 'x', storyEntries: [], updatedAt: '' }
    await db.dailyPages.bulkPut([
      { ...page, date: '2026-10-01', customFlags: [true, null, false, null, null] },
      { ...page, date: '2026-10-02', customFlags: [null, null, true, null, null] },
      // Pre-v11 undefined holes and the object shape sync can deliver.
      { ...page, date: '2026-10-03', customFlags: [true, undefined] as never },
      { ...page, date: '2026-10-04', customFlags: { 1: false } as never },
    ])
  })

  it('counts only days with a boolean in the slot (null is not an entry)', async () => {
    expect(await countCustomFlagEntries(0)).toBe(2)
    expect(await countCustomFlagEntries(1)).toBe(1)
    expect(await countCustomFlagEntries(3)).toBe(0)
  })

  it('clears a slot to null and drops arrays left with no value', async () => {
    await renameCustomFlag(0, '新しい名前', true)
    expect((await db.dailyPages.get('2026-10-01'))?.customFlags).toEqual([null, null, false, null, null])
    expect((await db.dailyPages.get('2026-10-02'))?.customFlags).toEqual([null, null, true, null, null])
    expect((await db.dailyPages.get('2026-10-03'))?.customFlags).toBeUndefined()
    expect((await db.dailyPages.get('2026-10-04'))?.customFlags).toEqual([null, false, null, null, null])
    expect(await countCustomFlagEntries(0)).toBe(0)
  })
})
