import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { ReviewOverlapError, saveRecoveryReview } from './recoveryReviews'
import { saveRoughDay } from './dailyPages'
import { buildExportEnvelope, serializeExportEnvelope } from './export'
import { summarizeLocalRecords } from './localRecords'
import { stripSyncFields } from './syncFields'
import { fullSelection, parseImportText } from '@/features/importData/importData'
import { applyImport, previewImportDiff } from '@/features/importData/applyImport'
import { EMPTY_FORM } from '@/lib/recoveryReview'
import type { RecoveryReviewRecord } from './types'

// 振り返り (spec 更新履歴 2026-12-29).
beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

const period = { start: '2026-12-17', end: '2026-12-18' }

describe('saveRecoveryReview', () => {
  it('saves nothing without an answer, then trims and nulls empty text', async () => {
    expect(await saveRecoveryReview({ id: 'a', period, form: { ...EMPTY_FORM, signs: '  ' } })).toBe(false)
    expect(await db.recoveryReviews.count()).toBe(0)
    await saveRecoveryReview({ id: 'a', period, form: { ...EMPTY_FORM, nextTime: ' 早く寝る ', onsetDate: '2026-12-16' } })
    const r = (await db.recoveryReviews.get('a'))!
    expect(r).toMatchObject({
      periodStart: '2026-12-17',
      periodEnd: '2026-12-18',
      nextTime: '早く寝る',
      signs: null,
      onsetDate: '2026-12-16',
      onsetTimeSlot: null,
      signTags: [],
    })
    expect(r.createdAt).toMatch(/Z$/)
  })

  it('drops an onset date after the period', async () => {
    await saveRecoveryReview({ id: 'a', period, form: { ...EMPTY_FORM, signs: 'x', onsetDate: '2026-12-19' } })
    expect((await db.recoveryReviews.get('a'))!.onsetDate).toBeNull()
  })

  it('refuses an overlapping period, but lets a review widen itself', async () => {
    await saveRecoveryReview({ id: 'a', period, form: { ...EMPTY_FORM, signs: 'x' } })
    await expect(
      saveRecoveryReview({ id: 'b', period: { start: '2026-12-18', end: '2026-12-19' }, form: { ...EMPTY_FORM, signs: 'y' } }),
    ).rejects.toBeInstanceOf(ReviewOverlapError)
    await saveRecoveryReview({ id: 'a', period: { start: '2026-12-16', end: '2026-12-18' }, form: { ...EMPTY_FORM, signs: 'x' } })
    expect((await db.recoveryReviews.get('a'))!.periodStart).toBe('2026-12-16')
    expect(await db.recoveryReviews.count()).toBe(1)
  })

  it('counts as a local record', async () => {
    await saveRecoveryReview({ id: 'a', period, form: { ...EMPTY_FORM, signs: 'x' } })
    expect((await summarizeLocalRecords()).hasOtherRecords).toBe(true)
  })
})

describe('export and import', () => {
  it('round-trips roughDay and reviews, keeping null apart from absent', async () => {
    await saveRoughDay('2026-12-17', { tagOn: 'headache' })
    await saveRecoveryReview({ id: 'a', period, form: { ...EMPTY_FORM, recoveryTriggers: '散歩' } })
    const env = await buildExportEnvelope()
    expect(env.schemaVersion).toBe(14)
    expect(env.data.dailyPages[0].roughDay).toMatchObject({ bedBand: null, tags: ['headache'], cancelledPlans: null })
    const json = serializeExportEnvelope(env)
    expect(json).toContain('"bedBand":null')
    const parsed = parseImportText(json, json.length, db.verno)
    expect(parsed.data.dailyPages[0].roughDay).toEqual(env.data.dailyPages[0].roughDay)
    expect(parsed.data.recoveryReviews).toEqual(env.data.recoveryReviews.map(stripSyncFields))
    await Promise.all(db.tables.map((t) => t.clear()))
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    expect(stripSyncFields((await db.recoveryReviews.get('a'))!)).toEqual(stripSyncFields(env.data.recoveryReviews[0]))
  })

  it('reads an older backup without the new fields as no roughDay and no reviews', () => {
    const json = JSON.stringify({
      schemaVersion: 13,
      exportedAt: '',
      data: { dailyPages: [{ date: '2026-12-01', highlight: 'a', storyEntries: [], updatedAt: '' }] },
    })
    const parsed = parseImportText(json, json.length, 14)
    expect(parsed.data.recoveryReviews).toEqual([])
    expect(parsed.data.dailyPages[0]).not.toHaveProperty('roughDay')
  })

  it('skips bad, duplicate and in-file overlapping reviews with warnings', () => {
    const ok = (id: string, s: string, e: string): Partial<RecoveryReviewRecord> => ({ id, periodStart: s, periodEnd: e, signs: 'x' })
    const json = JSON.stringify({
      schemaVersion: 14,
      exportedAt: '',
      data: {
        recoveryReviews: [
          ok('a', '2026-12-01', '2026-12-02'),
          ok('a', '2026-12-05', '2026-12-05'),
          ok('b', '2026-12-02', '2026-12-03'),
          ok('c', '2026-12-09', '2026-12-08'),
          { id: 'd', periodStart: '2026-12-10', periodEnd: '2026-12-10' },
          { ...ok('e', '2026-12-12', '2026-12-12'), onsetDate: '2026-12-13' },
        ],
      },
    })
    const parsed = parseImportText(json, json.length, 14)
    expect(parsed.data.recoveryReviews.map((r) => r.id)).toEqual(['a', 'e'])
    expect(parsed.data.recoveryReviews[1].onsetDate).toBeNull()
    const w = parsed.warnings.join('\n')
    expect(w).toMatch(/IDが重複/)
    expect(w).toMatch(/ファイル内のほかの振り返りと期間が重なる/)
    expect(w).toMatch(/期間の最終日より後/)
  })

  it('takes reviews overlapping the range, and leaves out ones overlapping a review on this device', async () => {
    await saveRecoveryReview({ id: 'local', period: { start: '2026-12-10', end: '2026-12-11' }, form: { ...EMPTY_FORM, signs: 'x' } })
    const json = JSON.stringify({
      schemaVersion: 14,
      exportedAt: '',
      data: {
        recoveryReviews: [
          { id: 'clash', periodStart: '2026-12-11', periodEnd: '2026-12-12', signs: 'y' },
          { id: 'fine', periodStart: '2026-12-14', periodEnd: '2026-12-16', signs: 'z' },
          { id: 'far', periodStart: '2026-11-01', periodEnd: '2026-11-02', signs: 'w' },
        ],
      },
    })
    const parsed = parseImportText(json, json.length, 14)
    const range = { start: '2026-12-01', end: '2026-12-14' }
    const diff = await previewImportDiff(parsed, fullSelection(), range)
    expect(diff.recoveryReviews).toMatchObject({ create: 1, update: 0, skipped: 1 })
    await applyImport({ parsed, selection: fullSelection(), range, makeBackup: false })
    expect((await db.recoveryReviews.toArray()).map((r) => r.id).sort()).toEqual(['fine', 'local'])
  })
})
