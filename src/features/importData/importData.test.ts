import { describe, expect, it } from 'vitest'
import {
  ImportFileError,
  MAX_IMPORT_FILE_BYTES,
  availableDateBounds,
  datesWithData,
  dependencyWarnings,
  fullSelection,
  parseImportText,
  selectedRows,
} from './importData'
import type { ExportData } from '@/db/export'
import { FULL_DAILY_PAGE } from '@/test/fullDailyPage'
import { STORY_MARK } from '@/lib/storyEntry'

const CURRENT = 6

function envelope(data: Partial<Record<string, unknown[]>>, schemaVersion: number | undefined = CURRENT): string {
  const full = {
    habits: [],
    monthlyPages: [],
    dailyPages: [],
    habitResults: [],
    appSettings: [],
    ...data,
  }
  const root: Record<string, unknown> = { exportedAt: '2026-09-04T00:00:00.000Z', data: full }
  if (schemaVersion !== undefined) root.schemaVersion = schemaVersion
  return JSON.stringify(root)
}

function parse(json: string) {
  return parseImportText(json, json.length, CURRENT)
}

describe('parseImportText — envelope guards', () => {
  it('parses a well-formed envelope and counts rows', () => {
    const res = parse(
      envelope({
        habits: [{ habitId: 'h1', sortOrder: 0, name: '読書', category: '', attackCriteria: '', defenseCriteria: '', active: true }],
        dailyPages: [{ date: '2026-08-01', highlight: 'x', gratitudeNotes: [], storyEntries: [], updatedAt: '' }],
      }),
    )
    expect(res.counts.habits).toBe(1)
    expect(res.counts.dailyPages).toBe(1)
    expect(res.sourceSchemaVersion).toBe(6)
    expect(res.exportedAt).toBe('2026-09-04T00:00:00.000Z')
  })

  it('rejects a file over the size limit before parsing', () => {
    expect(() => parseImportText('{}', MAX_IMPORT_FILE_BYTES + 1, CURRENT)).toThrow(ImportFileError)
    try {
      parseImportText('{}', MAX_IMPORT_FILE_BYTES + 1, CURRENT)
    } catch (e) {
      expect((e as ImportFileError).kind).toBe('too-large')
    }
  })

  it('rejects non-JSON', () => {
    try {
      parse('not json{')
    } catch (e) {
      expect((e as ImportFileError).kind).toBe('parse')
    }
  })

  it('reads a flat legacy file (no envelope) as schema v5', () => {
    const flat = JSON.stringify({
      habits: [{ habitId: 'h1', sortOrder: 0, name: '', category: '', attackCriteria: '', defenseCriteria: '', active: true }],
      dailyPages: [{ date: '2026-08-01', highlight: 'x', gratitudeNotes: [], storyEntries: [], customFlags: [true, false] }],
    })
    const res = parseImportText(flat, flat.length, CURRENT)
    expect(res.sourceSchemaVersion).toBe(5)
    expect(res.counts.habits).toBe(1)
    expect(res.data.dailyPages[0].customFlags).toEqual([true, false, null, null, null])
    expect(res.warnings.some((w) => w.includes('v5'))).toBe(true)
  })

  it('rejects an envelope that omits schemaVersion', () => {
    try {
      parse(envelope({}, undefined))
    } catch (e) {
      expect((e as ImportFileError).kind).toBe('shape')
    }
  })

  it('rejects a file that is neither an envelope nor a table container', () => {
    try {
      parseImportText('{"foo":1}', 10, CURRENT)
    } catch (e) {
      expect((e as ImportFileError).kind).toBe('shape')
    }
  })

  it('rejects a schemaVersion newer than the app', () => {
    try {
      parse(envelope({}, CURRENT + 1))
    } catch (e) {
      expect((e as ImportFileError).kind).toBe('version-newer')
    }
  })

  it('accepts an older schemaVersion', () => {
    expect(() => parse(envelope({}, 5))).not.toThrow()
  })

  it('rejects a table key that is not an array', () => {
    const json = JSON.stringify({ schemaVersion: CURRENT, data: { habits: {} } })
    try {
      parse(json)
    } catch (e) {
      expect((e as ImportFileError).kind).toBe('shape')
    }
  })
})

describe('parseImportText — record validation & normalization', () => {
  it('aborts on a malformed date', () => {
    try {
      parse(envelope({ dailyPages: [{ date: '2026-8-1', highlight: '', gratitudeNotes: [], storyEntries: [] }] }))
    } catch (e) {
      expect((e as ImportFileError).kind).toBe('validation')
      expect((e as ImportFileError).message).toContain('dailyPages[0].date')
    }
  })

  it('drops an out-of-range score instead of aborting', () => {
    const res = parse(
      envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', gratitudeNotes: [], storyEntries: [], moodScore: 12 }] }),
    )
    expect(res.data.dailyPages[0].moodScore).toBeUndefined()
  })

  it('drops an out-of-range focusScore instead of aborting', () => {
    const res = parse(
      envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', gratitudeNotes: [], storyEntries: [], focusScore: 0 }] }),
    )
    expect(res.data.dailyPages[0].focusScore).toBeUndefined()
  })

  it('keeps alcoholAmount within 0-3 and drops out-of-range values', () => {
    const inRange = parse(
      envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', gratitudeNotes: [], storyEntries: [], alcoholAmount: 3 }] }),
    )
    expect(inRange.data.dailyPages[0].alcoholAmount).toBe(3)

    const outOfRange = parse(
      envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', gratitudeNotes: [], storyEntries: [], alcoholAmount: 4 }] }),
    )
    expect(outOfRange.data.dailyPages[0].alcoholAmount).toBeUndefined()
  })

  it('round-trips every daily page field through export JSON', () => {
    const res = parse(envelope({ dailyPages: [FULL_DAILY_PAGE] }))
    expect(res.data.dailyPages[0]).toEqual(FULL_DAILY_PAGE)
  })

  it('keeps caffeineAmount within 0-4 and drops invalid values', () => {
    const amountOf = (caffeineAmount: unknown) =>
      parse(envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', storyEntries: [], caffeineAmount }] })).data
        .dailyPages[0].caffeineAmount
    expect(amountOf(0)).toBe(0)
    expect(amountOf(4)).toBe(4)
    expect(amountOf(5)).toBeUndefined()
    expect(amountOf(-1)).toBeUndefined()
    expect(amountOf('2')).toBeUndefined()
  })

  it('drops an unknown caffeine time band', () => {
    const res = parse(
      envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', storyEntries: [], caffeineLastTimeBand: 'dawn' }] }),
    )
    expect(res.data.dailyPages[0].caffeineLastTimeBand).toBeUndefined()
  })

  it('drops the caffeine time band on a 0-cup day', () => {
    const res = parse(
      envelope({
        dailyPages: [{ date: '2026-08-01', highlight: '', storyEntries: [], caffeineAmount: 0, caffeineLastTimeBand: 'night' }],
      }),
    )
    expect(res.data.dailyPages[0].caffeineAmount).toBe(0)
    expect(res.data.dailyPages[0].caffeineLastTimeBand).toBeUndefined()
  })

  it('keeps activityStartMinutes up to 600 and clamps beyond it', () => {
    const res = parse(
      envelope({
        dailyPages: [
          { date: '2026-08-01', highlight: '', gratitudeNotes: [], storyEntries: [], activityStartMinutes: 500 },
          { date: '2026-08-02', highlight: '', gratitudeNotes: [], storyEntries: [], activityStartMinutes: 700 },
          { date: '2026-08-03', highlight: '', gratitudeNotes: [], storyEntries: [], activityStartMinutes: -5 },
        ],
      }),
    )
    expect(res.data.dailyPages.map((p) => p.activityStartMinutes)).toEqual([500, 600, 0])
  })

  it('keeps a valid focusScore although it is no longer entered on the daily page', () => {
    const res = parse(
      envelope({
        dailyPages: [{ date: '2026-08-01', highlight: '', gratitudeNotes: [], storyEntries: [], focusScore: 3 }],
      }),
    )
    expect(res.data.dailyPages[0].focusScore).toBe(3)
  })

  it('normalizes customFlags to five elements and coerces non-booleans', () => {
    const res = parse(
      envelope({
        dailyPages: [
          { date: '2026-08-01', highlight: '', gratitudeNotes: [], storyEntries: [], customFlags: [true, 'x', 1] },
        ],
      }),
    )
    expect(res.data.dailyPages[0].customFlags).toEqual([true, null, null, null, null])
  })

  it('accepts null holes and the object shape of customFlags, and drops an all-empty one', () => {
    const res = parse(
      envelope({
        dailyPages: [
          { date: '2026-08-01', highlight: '', storyEntries: [], customFlags: [null, true, null, null, false] },
          { date: '2026-08-02', highlight: '', storyEntries: [], customFlags: { 0: true, 2: false } },
          { date: '2026-08-03', highlight: '', storyEntries: [], customFlags: [null, null] },
        ],
      }),
    )
    expect(res.data.dailyPages[0].customFlags).toEqual([null, true, null, null, false])
    expect(res.data.dailyPages[1].customFlags).toEqual([true, null, false, null, null])
    expect(res.data.dailyPages[2].customFlags).toBeUndefined()
  })

  it('never carries cloud-sync fields from the file into the data', () => {
    const sync = { owner: 'someone@example.invalid', realmId: 'someone@example.invalid', $ts: 1 }
    const res = parse(
      envelope({
        dailyPages: [{ date: '2026-08-01', highlight: 'x', storyEntries: [], ...sync }],
        habits: [{ habitId: 'h1', sortOrder: 0, name: '', category: '', attackCriteria: '', defenseCriteria: '', active: true, ...sync }],
      }),
    )
    for (const row of [res.data.dailyPages[0], res.data.habits[0]]) {
      expect(Object.keys(row)).not.toContain('owner')
      expect(Object.keys(row)).not.toContain('realmId')
      expect(Object.keys(row)).not.toContain('$ts')
    }
  })

  it('rebuilds habitResults.id from date + habitId, ignoring the file value', () => {
    const res = parse(
      envelope({ habitResults: [{ id: 'WRONG', date: '2026-08-01', habitId: 'h1', status: 'ATTACK' }] }),
    )
    expect(res.data.habitResults[0].id).toBe('2026-08-01_h1')
  })

  it('skips habitResults with an invalid status and records a warning', () => {
    const res = parse(
      envelope({
        habitResults: [
          { id: 'a', date: '2026-08-01', habitId: 'h1', status: 'MISS' },
          { id: 'b', date: '2026-08-02', habitId: 'h1', status: 'DEFENSE' },
        ],
      }),
    )
    expect(res.data.habitResults).toHaveLength(1)
    expect(res.warnings[0]).toContain('1 件')
  })

  it('keeps achievementLevel within 1-10 and drops out-of-range values', () => {
    const inRange = parse(
      envelope({
        monthlyPages: [{ monthId: '2026-08', goals: [{ id: 'g1', text: 'x', achievementLevel: 10 }] }],
      }),
    )
    expect(inRange.data.monthlyPages[0].goals[0].achievementLevel).toBe(10)

    const outOfRange = parse(
      envelope({
        monthlyPages: [{ monthId: '2026-08', goals: [{ id: 'g1', text: 'x', achievementLevel: 11 }] }],
      }),
    )
    expect(outOfRange.data.monthlyPages[0].goals[0].achievementLevel).toBeUndefined()
  })

  it("keeps only the id='app' row of appSettings", () => {
    const res = parse(
      envelope({
        appSettings: [
          { id: 'app', habitTrackerLimit: 5, improvementMetricsLimit: 3, customFlagLabels: [], sleepBedTimeThreshold: '00:00', sleepWakeTimeThreshold: '07:00', updatedAt: '' },
          { id: 'stray', habitTrackerLimit: 1 },
        ],
      }),
    )
    expect(res.data.appSettings).toHaveLength(1)
    expect(res.data.appSettings[0].customFlagLabels).toHaveLength(5)
  })

  it("aborts when appSettings has two id='app' rows", () => {
    try {
      parse(envelope({ appSettings: [{ id: 'app' }, { id: 'app' }] }))
    } catch (e) {
      expect((e as ImportFileError).kind).toBe('validation')
    }
  })

  it('clamps appSettings limits into 1-10', () => {
    const res = parse(envelope({ appSettings: [{ id: 'app', habitTrackerLimit: 99, improvementMetricsLimit: 0 }] }))
    expect(res.data.appSettings[0].habitTrackerLimit).toBe(10)
    expect(res.data.appSettings[0].improvementMetricsLimit).toBe(1)
  })

  // lastExportPromptWeekKeyは2026-09-09追加時からこの検証で欠落しており、
  // インポートのたびに無条件で失われていた(2026-09-15レビューで発見・修正)。
  it('keeps lastExportPromptWeekKey and lastDailyMessage fields across import', () => {
    const res = parse(
      envelope({
        appSettings: [
          { id: 'app', lastExportPromptWeekKey: '2026-W37', lastDailyMessageId: 'msg-01', lastDailyMessageDate: '2026-09-15' },
        ],
      }),
    )
    expect(res.data.appSettings[0].lastExportPromptWeekKey).toBe('2026-W37')
    expect(res.data.appSettings[0].lastDailyMessageId).toBe('msg-01')
    expect(res.data.appSettings[0].lastDailyMessageDate).toBe('2026-09-15')
  })

  it('drops lastDailyMessageDate when malformed but keeps the record valid', () => {
    const res = parse(envelope({ appSettings: [{ id: 'app', lastDailyMessageDate: 'not-a-date' }] }))
    expect(res.data.appSettings[0].lastDailyMessageDate).toBeUndefined()
  })
})

describe('shape migration', () => {
  it('converts storyNote -> storyEntries for pre-v3 backups', () => {
    const res = parse(envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', storyNote: 'hello' }] }, 2))
    const entries = res.data.dailyPages[0].storyEntries
    expect(entries).toHaveLength(1)
    expect(entries[0].text).toBe('hello')
    expect(typeof entries[0].id).toBe('string')
  })

  it('converts v9 string[] storyEntries to { id, text } without warnings', () => {
    const res = parse(envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', storyEntries: ['a', ' ', 'b'] }] }, 6))
    expect(res.data.dailyPages[0].storyEntries.map((e) => e.text)).toEqual(['a', 'b'])
    expect(res.warnings.filter((w) => w.includes('ストーリー'))).toEqual([])
  })

  // A pre-v10 app can still open a v10 DB and export it stamped with its own
  // (older) version, so the shape is judged per element, not by the stamp.
  it('keeps object entries in a file stamped with an older version', () => {
    const entry = FULL_DAILY_PAGE.storyEntries[1]
    const res = parse(envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', storyEntries: ['old', entry] }] }, 5))
    const entries = res.data.dailyPages[0].storyEntries
    expect(entries[0].text).toBe('old')
    expect(entries[1]).toEqual(entry)
  })

  it('keeps an entry with broken structured data as a plain entry, with a warning', () => {
    const res = parse(
      envelope({
        dailyPages: [
          {
            date: '2026-08-01',
            highlight: '',
            storyEntries: [{ id: 'x', text: '本文', structured: { timeSlot: 'noon', event: 'e', ratings: {} } }],
          },
        ],
      }),
    )
    expect(res.data.dailyPages[0].storyEntries).toEqual([{ id: 'x', text: '本文' }])
    expect(res.warnings.some((w) => w.includes('通常の追記'))).toBe(true)
  })

  it('drops out-of-range ratings, rebuilds text and re-issues duplicate ids', () => {
    const structured = { timeSlot: 'morning', event: ' e ', ratings: { focus: 9, mood: 2 }, createdAt: 'c', updatedAt: 'u' }
    const res = parse(
      envelope({
        dailyPages: [
          {
            date: '2026-08-01',
            highlight: '',
            storyEntries: [
              { id: 'dup', text: 'stale', structured },
              { id: 'dup', text: 'plain' },
              42,
            ],
          },
        ],
      }),
    )
    const [a, b] = res.data.dailyPages[0].storyEntries
    expect(a.structured?.ratings).toEqual({ mood: 2 })
    expect(a.structured?.event).toBe('e')
    expect(a.text).toBe(`${STORY_MARK}朝\n気分2（微妙）\n【出来事】\ne`)
    expect(b.id).not.toBe('dup')
    expect(res.data.dailyPages[0].storyEntries).toHaveLength(2)
    expect(res.warnings.some((w) => w.includes('スキップ'))).toBe(true)
    expect(res.warnings.some((w) => w.includes('振り直し'))).toBe(true)
  })

  it('converts breakfastEaten/alcohol/medication -> customFlags for pre-v5 backups', () => {
    const res = parse(
      envelope({ dailyPages: [{ date: '2026-08-01', highlight: '', breakfastEaten: true, alcoholConsumed: false }] }, 4),
    )
    expect(res.data.dailyPages[0].customFlags).toEqual([true, false, null, null, null])
  })
})

describe('selection & range helpers', () => {
  const data: ExportData = {
    habits: [{ habitId: 'h1', sortOrder: 0, name: '', category: '', attackCriteria: '', defenseCriteria: '', active: false }],
    monthlyPages: [],
    dailyPages: [
      { date: '2026-08-01', highlight: 'a', storyEntries: [], updatedAt: '' },
      { date: '2026-08-10', highlight: 'b', storyEntries: [], updatedAt: '' },
      { date: '2026-08-20', highlight: 'c', storyEntries: [], updatedAt: '' },
    ],
    habitResults: [{ id: '2026-08-05_h1', date: '2026-08-05', habitId: 'h1', status: 'ATTACK' }],
    appSettings: [],
    schedulePatterns: [],
    scheduleDays: [],
    readingNotes: [{ id: 'n1', title: '本', progress: 10, createdAt: '', updatedAt: '' }],
    pvtSessions: [],
    recoveryReviews: [],
  }

  it('availableDateBounds spans dailyPages + habitResults', () => {
    expect(availableDateBounds(data)).toEqual({ start: '2026-08-01', end: '2026-08-20' })
  })

  it('datesWithData unions both date-keyed tables', () => {
    expect(datesWithData(data).has('2026-08-05')).toBe(true)
    expect(datesWithData(data).size).toBe(4)
  })

  it('range filter applies only to dailyPages and habitResults', () => {
    const rows = selectedRows(data, fullSelection(), { start: '2026-08-08', end: '2026-08-15' })
    expect(rows.dailyPages.map((p) => p.date)).toEqual(['2026-08-10'])
    expect(rows.habitResults).toHaveLength(0)
    expect(rows.habits).toHaveLength(1) // untouched by range
  })

  it('deselecting a table drops its rows entirely', () => {
    const rows = selectedRows(data, { ...fullSelection(), dailyPages: false }, null)
    expect(rows.dailyPages).toHaveLength(0)
  })

  it('warns when habitResults is selected without habits', () => {
    const w = dependencyWarnings(data, { ...fullSelection(), habits: false })
    expect(w.join()).toContain('習慣')
  })
})

describe('parseImportText — readingNotes (2026-12-14)', () => {
  it('reads an older backup without the table as empty', () => {
    expect(parse(envelope({})).data.readingNotes).toEqual([])
  })

  it('skips bad rows with warnings, snaps progress, keeps 100% without a date as 「読了日不明」', () => {
    const res = parse(
      envelope({
        readingNotes: [
          { id: 'a', title: ' 本A ', progress: 44, finishedDate: '2026-01-01', author: '  ', createdAt: 'c', updatedAt: 'u' },
          { id: 'b', title: '本B', progress: 100 },
          { id: 'c', title: '' },
          { title: 'no id' },
          'junk',
          { id: 'a', title: '重複' },
        ],
      }),
    )
    expect(res.data.readingNotes).toHaveLength(2)
    expect(res.data.readingNotes[0]).toEqual({ id: 'a', title: '本A', progress: 40, createdAt: 'c', updatedAt: 'u' })
    expect(res.data.readingNotes[1]).toMatchObject({ id: 'b', progress: 100 })
    expect(res.data.readingNotes[1]).not.toHaveProperty('finishedDate')
    expect(res.warnings.join('\n')).toMatch(/読書メモ 3 件を、タイトルかIDが不正/)
    expect(res.warnings.join('\n')).toMatch(/読書メモ 1 件を、IDが重複/)
    expect(res.warnings.join('\n')).toMatch(/読了日不明/)
  })

  it('is not range-filtered (all or nothing)', () => {
    const parsed = parse(envelope({ readingNotes: [{ id: 'a', title: '本', progress: 10 }] }))
    const rows = selectedRows(parsed.data, fullSelection(), { start: '2030-01-01', end: '2030-01-02' })
    expect(rows.readingNotes).toHaveLength(1)
    expect(selectedRows(parsed.data, { ...fullSelection(), readingNotes: false }, null).readingNotes).toEqual([])
  })
})

describe('parseImportText — reaction test count (2026-12-16)', () => {
  const row = (over: Record<string, unknown>) => ({
    id: 'p',
    date: '2026-12-16',
    startedAt: '2026-12-16T09:00:00.000+09:00',
    status: 'aborted',
    ...over,
  })

  it('keeps abortReason user and maxStimuli only when the file has it', () => {
    const res = parse(
      envelope({
        pvtSessions: [
          row({ id: 'a', abortReason: 'user', protocol: { durationSec: 180, maxStimuli: 20 } }),
          row({ id: 'b', abortReason: 'bogus', protocol: { durationSec: 180 } }),
          row({ id: 'c' }),
        ],
      }),
    )
    const [a, b, c] = res.data.pvtSessions
    expect(a.abortReason).toBe('user')
    expect(a.protocol.maxStimuli).toBe(20)
    expect(b.abortReason).toBeNull()
    expect(b.protocol).not.toHaveProperty('maxStimuli')
    expect(c.protocol).not.toHaveProperty('maxStimuli')
    expect(c.protocol.durationSec).toBe(180)
  })

  it('rounds the count setting to 5-30 and drops a non-number', () => {
    const settings = (v: unknown) =>
      parse(envelope({ appSettings: [{ id: 'app', pvtMaxStimuli: v }] })).data.appSettings[0]
    expect(settings(3).pvtMaxStimuli).toBe(5)
    expect(settings(31).pvtMaxStimuli).toBe(30)
    expect(settings(12.4).pvtMaxStimuli).toBe(12)
    expect(settings('20')).not.toHaveProperty('pvtMaxStimuli')
  })
})
