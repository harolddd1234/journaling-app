import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from './schema'
import { addPvtSession, PVT_DRAFT_KEY, recoverPvtDraft, setPvtFlags, writePvtDraft, type NewPvtSession } from './pvtSessions'
import { summarizeLocalRecords } from './localRecords'
import { buildExportEnvelope, serializeExportEnvelope } from './export'
import { stripSyncFields } from './syncFields'
import { dismissPvtPrompt, getAppSettings, updateAppSettings } from './appSettings'
import { fullSelection, parseImportText } from '@/features/importData/importData'
import { applyImport } from '@/features/importData/applyImport'
import { PVT_PROTOCOL, summarizeTrials } from '@/lib/pvt'
import { SLEEP_QUALITY_ANCHORS_HIDDEN_SINCE, SLEEP_QUALITY_ANCHORS_SINCE } from '@/lib/constants'
import { todayStr } from '@/lib/date'
import type { PvtTrial } from './types'

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  }
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
  vi.stubGlobal('localStorage', memoryStorage())
})

const trials: PvtTrial[] = [
  { type: 'response', stimulusAtMs: 2000, rtMs: 280, respondedAtMs: 2280, input: 'touch' },
  { type: 'falseStart', stimulusAtMs: null, rtMs: null, respondedAtMs: 4000, input: 'touch' },
  { type: 'timeout', stimulusAtMs: 8000, rtMs: 30000, respondedAtMs: null, input: null },
]

const session = (id: string, over: Partial<NewPvtSession> = {}): NewPvtSession => ({
  id,
  date: '2026-12-16',
  startedAt: `2026-12-16T09:0${id.length % 10}:00.000+09:00`,
  endedAt: '2026-12-16T09:10:00.000+09:00',
  slot: 'wake',
  timeSlot: 'forenoon',
  status: 'completed',
  abortReason: null,
  excluded: false,
  protocol: PVT_PROTOCOL,
  device: { inputType: 'touch', coarsePointer: true, platform: 'iPhone', userAgent: 'ua', appVersion: 'dev', timingSource: 'event' },
  preSleepiness: 3,
  trials,
  summary: summarizeTrials(trials),
  updatedAt: 't',
  ...over,
})

describe('pvtSessions', () => {
  it('marks the first 3 completed sessions as practice', async () => {
    const a = await addPvtSession(session('a'))
    await addPvtSession(session('ab', { status: 'aborted', abortReason: 'background' }))
    const b = await addPvtSession(session('abc'))
    const c = await addPvtSession(session('abcd'))
    const d = await addPvtSession(session('abcde'))
    expect([a.isPractice, b.isPractice, c.isPractice, d.isPractice]).toEqual([true, true, true, false])
    expect((await db.pvtSessions.get('ab'))?.isPractice).toBe(false)
  })

  it('writes the same id once and changes only the flags', async () => {
    await addPvtSession(session('a'))
    await addPvtSession(session('a', { preSleepiness: 5 }))
    expect(await db.pvtSessions.count()).toBe(1)
    await setPvtFlags('a', { excluded: true })
    const row = stripSyncFields((await db.pvtSessions.get('a'))!)
    expect(row).toMatchObject({ excluded: true, isPractice: true, preSleepiness: 3 })
  })

  it('recovers a leftover draft as aborted, once', async () => {
    writePvtDraft(session('d', { status: 'aborted', abortReason: 'unknown' }))
    await recoverPvtDraft()
    await recoverPvtDraft()
    expect(localStorage.getItem(PVT_DRAFT_KEY)).toBeNull()
    expect(await db.pvtSessions.get('d')).toMatchObject({ status: 'aborted', abortReason: 'unknown', isPractice: false })
  })

  it('keeps the 中断 reason of a draft left by ［中断する］', async () => {
    writePvtDraft(session('u', { status: 'aborted', abortReason: 'user' }))
    await recoverPvtDraft()
    expect(await db.pvtSessions.get('u')).toMatchObject({ status: 'aborted', abortReason: 'user' })
  })

  it('counts as a local record (a device with only tests is not empty)', async () => {
    await addPvtSession(session('a'))
    expect((await summarizeLocalRecords()).hasRecords).toBe(true)
  })

  it('round-trips through export and import, with the anchors date in the settings row', async () => {
    await addPvtSession(session('a'))
    await updateAppSettings({ pvtPromptEnabled: false })
    await dismissPvtPrompt('wake', false)
    const env = await buildExportEnvelope()
    expect(env.schemaVersion).toBe(13)
    expect(env.data.appSettings[0]).toMatchObject({
      sleepQualityAnchorsSince: SLEEP_QUALITY_ANCHORS_SINCE,
      sleepQualityAnchorsHiddenSince: SLEEP_QUALITY_ANCHORS_HIDDEN_SINCE,
      pvtPromptEnabled: false,
    })
    const json = serializeExportEnvelope(env)
    const parsed = parseImportText(json, json.length, db.verno)
    expect(parsed.counts.pvtSessions).toBe(1)
    expect(parsed.data.pvtSessions[0]).toEqual(stripSyncFields(env.data.pvtSessions[0]))
    // Not stored: the anchors date, and the day's dismissals.
    expect(parsed.data.appSettings[0]).not.toHaveProperty('sleepQualityAnchorsSince')
    expect(parsed.data.appSettings[0]).not.toHaveProperty('sleepQualityAnchorsHiddenSince')
    expect(parsed.data.appSettings[0]).not.toHaveProperty('pvtPromptDismissed')
    await db.pvtSessions.clear()
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    expect(stripSyncFields((await db.pvtSessions.get('a'))!)).toEqual(stripSyncFields(env.data.pvtSessions[0]))
    expect((await getAppSettings()).pvtPromptEnabled).toBe(false)
  })

  it('import skips bad sessions and recomputes the summary after dropping bad trials', () => {
    const bad = { ...session('b'), trials: [...trials, { type: 'response', rtMs: null }] }
    const json = JSON.stringify({
      schemaVersion: 13,
      exportedAt: '',
      data: { pvtSessions: [session('a'), session('a'), { id: 'x', date: 'nope', startedAt: 'z' }, bad] },
    })
    const parsed = parseImportText(json, json.length, 13)
    expect(parsed.data.pvtSessions.map((s) => s.id)).toEqual(['a', 'b'])
    expect(parsed.data.pvtSessions[1].trials).toHaveLength(3)
    expect(parsed.data.pvtSessions[1].summary).toEqual(summarizeTrials(trials))
    expect(parsed.warnings.join('\n')).toMatch(/反応テストの記録 1 件を、ID・日付/)
    expect(parsed.warnings.join('\n')).toMatch(/IDが重複/)
    expect(parsed.warnings.join('\n')).toMatch(/試行 1 件/)
  })

  it('a v12 backup reads with no sessions', () => {
    const json = JSON.stringify({ schemaVersion: 12, exportedAt: '', data: { dailyPages: [] } })
    expect(parseImportText(json, json.length, 13).data.pvtSessions).toEqual([])
  })

  it('dismissPvtPrompt accumulates for today', async () => {
    await dismissPvtPrompt('wake', false)
    await dismissPvtPrompt('midday', true)
    expect((await getAppSettings()).pvtPromptDismissed).toEqual({ date: todayStr(), slots: ['wake', 'midday'], allDay: true })
  })
})

describe('sleep diary import', () => {
  it('drops out-of-range values with a warning and keeps 0', () => {
    const json = JSON.stringify({
      schemaVersion: 13,
      exportedAt: '',
      data: {
        dailyPages: [
          {
            date: '2026-12-16',
            highlight: '',
            inBedTime: '23:10',
            sleepLatencyMin: 0,
            awakeningsCount: 9,
            wasoMin: 700,
          },
        ],
      },
    })
    const parsed = parseImportText(json, json.length, 13)
    const p = parsed.data.dailyPages[0]
    expect(p.inBedTime).toBe('23:10')
    expect(p.sleepLatencyMin).toBe(0)
    expect(p.awakeningsCount).toBeUndefined()
    expect(p.wasoMin).toBeUndefined()
    expect(parsed.warnings.join('\n')).toMatch(/睡眠日誌の値 2 件/)
  })
})
