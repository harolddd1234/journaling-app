import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { getDailyPage, getDaysSinceLastHighlight, getRecentDailyPages, saveDailyPage } from './dailyPages'
import { getAppSettings, renameCustomFlag, setCustomFlagFlags, updateAppSettings } from './appSettings'
import { getMonthlyPage, setTopGoals, updateGoals } from './monthlyPages'
import { commitPatternChanges, getScheduleDay, saveActualItem } from './schedule'
import { exportAllData } from './export'
import { toDailyContent } from '@/lib/dailyPageDiff'
import { addDays, todayStr } from '@/lib/date'
import { applyImport } from '@/features/importData/applyImport'
import { fullSelection, parseImportText } from '@/features/importData/importData'
import type { ActualItem, SchedulePatternRecord, StoryEntry } from './types'

// クラウド同期 段階③: field-level saves and read-time defaults.

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

/** The row as stored, bypassing the reading hook (filter() sees raw values). */
async function rawDaily(date: string): Promise<Record<string, unknown> | undefined> {
  let raw: Record<string, unknown> | undefined
  await db.dailyPages
    .filter((r) => {
      if (r.date === date) raw = { ...(r as unknown as Record<string, unknown>) }
      return false
    })
    .count()
  if (raw) for (const k of ['owner', 'realmId', '$ts']) delete raw[k]
  return raw
}

async function rawTableRow(table: 'appSettings' | 'monthlyPages' | 'scheduleDays', key: string) {
  let raw: Record<string, unknown> | undefined
  await (db[table] as unknown as { filter: (f: (r: Record<string, unknown>) => boolean) => { count: () => Promise<number> } })
    .filter((r) => {
      if (r.id === key || r.monthId === key || r.date === key) raw = { ...r }
      return false
    })
    .count()
  if (raw) for (const k of ['owner', 'realmId', '$ts']) delete raw[k]
  return raw
}

const entry = (id: string, text = id): StoryEntry => ({ id, text })

describe('reading hook (missing fields read as defaults)', () => {
  it('fills a partial daily row on get, toArray and where queries, without writing it back', async () => {
    await db.dailyPages.upsert('2026-12-01', { moodScore: 3, updatedAt: 't' })
    expect(await db.dailyPages.get('2026-12-01')).toMatchObject({ highlight: '', storyEntries: [], moodScore: 3 })
    expect((await db.dailyPages.toArray())[0]).toMatchObject({ highlight: '' })
    expect(await getDailyPage('2026-12-01')).toMatchObject({ highlight: '', storyEntries: [] })
    // A further field-level write keeps the row partial (defaults never stored).
    await db.dailyPages.upsert('2026-12-01', { sleepQuality: 2 })
    expect(await rawDaily('2026-12-01')).toEqual({ date: '2026-12-01', moodScore: 3, sleepQuality: 2, updatedAt: 't' })
  })

  it('keeps the soft reminder and weekly dots working with a highlight-less row', async () => {
    const today = todayStr()
    await db.dailyPages.upsert(today, { moodScore: 3 })
    await db.dailyPages.put({ date: addDays(today, -2), highlight: 'wrote', storyEntries: [], updatedAt: '' })
    expect(await getDaysSinceLastHighlight(today)).toBe(2)
    const recent = await getRecentDailyPages(7)
    expect(recent.filter((p) => p.highlight.trim() !== '').map((p) => p.date)).toEqual([addDays(today, -2)])
  })

  it('fills monthly pages, schedule days and app settings', async () => {
    await db.monthlyPages.upsert('2026-12', { topGoalIds: [] })
    expect(await getMonthlyPage('2026-12')).toMatchObject({ goals: [], improvementMetrics: [], topGoalIds: [] })
    await db.scheduleDays.upsert('2026-12-01', { actual: [] })
    expect(await getScheduleDay('2026-12-01')).toMatchObject({ idealSnapshot: null, patternId: null, patternName: null })
    await db.appSettings.upsert('app', { lastDailyMessageDate: '2026-12-01' })
    const s = await getAppSettings()
    expect(s.habitTrackerLimit).toBeGreaterThan(0)
    expect(s.customFlagLabels).toHaveLength(5)
    expect(s.lastDailyMessageDate).toBe('2026-12-01')
  })

  it('exports filled rows that import back', async () => {
    await db.dailyPages.upsert('2026-12-01', { moodScore: 3 })
    await db.scheduleDays.upsert('2026-12-01', { actual: [] })
    const data = await exportAllData()
    expect(data.dailyPages[0]).toMatchObject({ highlight: '', storyEntries: [] })
    const json = JSON.stringify({ schemaVersion: db.verno, exportedAt: '2026-12-01T00:00:00.000Z', data })
    await db.dailyPages.clear()
    const parsed = parseImportText(json, json.length, db.verno)
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    expect((await getDailyPage('2026-12-01'))?.moodScore).toBe(3)
  })
})

describe('field-level writes', () => {
  it('upsert with undefined removes the field, and nothing is queued for sync while logged out', async () => {
    await db.dailyPages.upsert('2026-12-01', { highlight: 'a', bedTime: '23:00' })
    await db.dailyPages.upsert('2026-12-01', { bedTime: undefined })
    expect(await rawDaily('2026-12-01')).toEqual({ date: '2026-12-01', highlight: 'a' })
    const mutationTables = db.tables.filter((t) => t.name.endsWith('_mutations'))
    const counts = await Promise.all(mutationTables.map((t) => t.count()))
    expect(counts.every((c) => c === 0)).toBe(true)
  })

  it('appSettings: writes only the given fields, creating a partial row when missing', async () => {
    await updateAppSettings({ lastDailyMessageDate: '2026-12-01', lastDailyMessageId: 'm1' })
    const raw = await rawTableRow('appSettings', 'app')
    expect(Object.keys(raw!).sort()).toEqual(['id', 'lastDailyMessageDate', 'lastDailyMessageId', 'updatedAt'])
    // Another device's change to a different field survives this device's write.
    await db.appSettings.update('app', { sleepBedTimeThreshold: '01:00' })
    await updateAppSettings({ lastExportPromptWeekKey: '2026-W49' })
    expect((await getAppSettings()).sleepBedTimeThreshold).toBe('01:00')
    await setCustomFlagFlags(3, { visible: true })
    expect((await getAppSettings()).sleepBedTimeThreshold).toBe('01:00')
    expect((await getAppSettings()).customFlagLabels[3].visible).toBe(true)
  })

  it('appSettings: limits are clamped on write and on read', async () => {
    await updateAppSettings({ habitTrackerLimit: 999 })
    expect((await getAppSettings()).habitTrackerLimit).toBe(10)
    await db.appSettings.update('app', { improvementMetricsLimit: 0 })
    expect((await getAppSettings()).improvementMetricsLimit).toBe(1)
  })

  it('renameCustomFlag clears only customFlags, leaving the rest of each day', async () => {
    await db.dailyPages.put({ date: '2026-12-01', highlight: 'h', storyEntries: [], updatedAt: 'old', moodScore: 4, customFlags: [true, null, null, null, null] })
    await renameCustomFlag(0, '新', true)
    expect(await rawDaily('2026-12-01')).toEqual({ date: '2026-12-01', highlight: 'h', storyEntries: [], updatedAt: 'old', moodScore: 4 })
  })

  it('monthly pages: written without a pre-created row; other fields survive', async () => {
    await setTopGoals('2026-12', ['g1'])
    expect(await rawTableRow('monthlyPages', '2026-12')).toMatchObject({ monthId: '2026-12', topGoalIds: ['g1'] })
    expect((await getMonthlyPage('2026-12')).goals).toEqual([])
    await db.monthlyPages.update('2026-12', { improvementMetrics: [{ id: 'm', label: 'x', value: '1' }] })
    await updateGoals('2026-12', [{ id: 'g1', text: '目標' }])
    expect(await getMonthlyPage('2026-12')).toMatchObject({
      goals: [{ id: 'g1', text: '目標' }],
      topGoalIds: ['g1'],
      improvementMetrics: [{ id: 'm', label: 'x', value: '1' }],
    })
  })
})

describe('saveDailyPage with a base (the screen\'s last known DB state)', () => {
  const D = '2026-12-01'

  it('keeps a field another device wrote after the screen loaded', async () => {
    await saveDailyPage(D, { highlight: 'a' })
    const base = toDailyContent(await getDailyPage(D))
    await db.dailyPages.update(D, { bedTime: '23:30' }) // arrives from another device
    await saveDailyPage(D, { highlight: 'ab' }, { base })
    expect(await getDailyPage(D)).toMatchObject({ highlight: 'ab', bedTime: '23:30' })
  })

  it('clears a field the screen cleared', async () => {
    await saveDailyPage(D, { highlight: 'a', moodScore: 3 })
    const base = toDailyContent(await getDailyPage(D))
    await saveDailyPage(D, { highlight: 'a' }, { base })
    expect((await getDailyPage(D))?.moodScore).toBeUndefined()
  })

  it('writes nothing when nothing changed (updatedAt stays)', async () => {
    await saveDailyPage(D, { highlight: 'a' })
    const before = await getDailyPage(D)
    await saveDailyPage(D, { highlight: 'a ' }, { base: toDailyContent(before) })
    expect((await getDailyPage(D))?.updatedAt).toBe(before?.updatedAt)
  })

  it('a carried-over time is saved when the DB has none, but never replaces a real one', async () => {
    const empty = toDailyContent(undefined)
    await saveDailyPage(D, { highlight: 'a', bedTime: '00:15' }, { base: empty, prefilled: ['bedTime'] })
    expect((await getDailyPage(D))?.bedTime).toBe('00:15')

    await db.dailyPages.clear()
    await db.dailyPages.put({ date: D, highlight: '', storyEntries: [], updatedAt: '', bedTime: '23:30' })
    await saveDailyPage(D, { highlight: 'a', bedTime: '00:15' }, { base: empty, prefilled: ['bedTime'] })
    expect(await getDailyPage(D)).toMatchObject({ highlight: 'a', bedTime: '23:30' })
  })

  it('merges story entries by id onto the DB list', async () => {
    await saveDailyPage(D, { highlight: '', storyEntries: [entry('a')] })
    const base = toDailyContent(await getDailyPage(D))
    // Another device adds an entry meanwhile.
    await db.dailyPages.update(D, { storyEntries: [entry('a'), entry('theirs')] })
    await saveDailyPage(D, { highlight: '', storyEntries: [entry('a'), entry('mine')] }, { base })
    expect((await getDailyPage(D))?.storyEntries.map((e) => e.id)).toEqual(['a', 'theirs', 'mine'])
  })

  it('deletes the row only when the merged result is empty', async () => {
    await saveDailyPage(D, { highlight: 'a' })
    const base = toDailyContent(await getDailyPage(D))
    await db.dailyPages.update(D, { moodScore: 2 }) // another device's entry
    await saveDailyPage(D, { highlight: '' }, { base })
    expect(await getDailyPage(D)).toMatchObject({ highlight: '', moodScore: 2 })
    await saveDailyPage(D, { highlight: '' })
    // Without a base the input replaces every field, as before stage ③.
    expect(await getDailyPage(D)).toBeUndefined()
  })
})

describe('schedule (field-level)', () => {
  const TODAY = '2026-11-16'
  const act = (id: string): ActualItem => ({ id, title: id, startMin: 0, endMin: 30, memo: null, marker: null, centerPin: false, idealItemId: null })
  const pattern = (id: string, items = [] as SchedulePatternRecord['items']): SchedulePatternRecord => ({
    id,
    name: id,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    items,
    createdDate: '2026-11-09',
    sortOrder: 0,
    updatedAt: 'orig',
  })

  it('a row with only actuals is not taken as frozen, and freezing keeps its actuals', async () => {
    await saveActualItem('2026-11-15', act('x'), TODAY)
    expect(await rawTableRow('scheduleDays', '2026-11-15')).not.toHaveProperty('idealSnapshot')
    await db.schedulePatterns.put(pattern('p'))
    await commitPatternChanges(TODAY, (cur) => cur.map((p) => ({ ...p, name: 'renamed' })))
    const day = await getScheduleDay('2026-11-15')
    expect(day?.idealSnapshot).toEqual([])
    expect(day?.patternId).toBe('p')
    expect(day?.actual.map((a) => a.id)).toEqual(['x'])
  })

  it('writes only the patterns that changed', async () => {
    await db.schedulePatterns.bulkPut([pattern('a'), { ...pattern('b'), weekdays: [], sortOrder: 1 }])
    await commitPatternChanges(TODAY, (cur) => cur.map((p) => (p.id === 'b' ? { ...p, name: 'B' } : p)))
    expect((await db.schedulePatterns.get('a'))?.updatedAt).toBe('orig')
    expect(await db.schedulePatterns.get('b')).toMatchObject({ name: 'B' })
    expect((await db.schedulePatterns.get('b'))?.updatedAt).not.toBe('orig')
  })

  it('import keeps a local frozen ideal over a partial local row without crashing', async () => {
    await saveActualItem('2026-11-15', act('x'), TODAY)
    const file = {
      habits: [],
      monthlyPages: [],
      dailyPages: [],
      habitResults: [],
      appSettings: [],
      schedulePatterns: [],
      scheduleDays: [{ date: '2026-11-15', patternId: null, patternName: null, idealSnapshot: null, actual: [], updatedAt: '' }],
    }
    // Local noon, so the export day is 11/16 in every time zone (the day is cut at 5:00 local time).
    const exportedAt = new Date(2026, 10, 16, 12).toISOString()
    const json = JSON.stringify({ schemaVersion: db.verno, exportedAt, data: file })
    const parsed = parseImportText(json, json.length, db.verno)
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    // The import freezes unfrozen days (here with no patterns: []). Before the
    // reading hook, the partial local row's missing idealSnapshot was taken
    // for "frozen" and copied over as undefined.
    expect((await getScheduleDay('2026-11-15'))?.idealSnapshot).toEqual([])
  })
})
