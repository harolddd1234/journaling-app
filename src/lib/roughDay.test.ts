import { describe, expect, it } from 'vitest'
import type { RoughDay } from '@/db/types'
import { applyRoughPatch, checkRoughDay, newRoughDay, normalizeSignTags, roughDaySummary } from './roughDay'
import { isContentEmpty, toDailyContent } from './dailyPageDiff'

// Spec 更新履歴 2026-12-29.
const base: RoughDay = {
  enteredAt: '2026-12-17T10:05:00.000+09:00',
  enteredLate: false,
  bedBand: null,
  wakeBand: null,
  tags: [],
  cancelledPlans: null,
}

describe('checkRoughDay', () => {
  it('keeps absent as absent and a valid value as is', () => {
    expect(checkRoughDay(undefined)).toEqual({ value: undefined, repaired: false })
    expect(checkRoughDay(null)).toEqual({ value: undefined, repaired: false })
    const full = { ...base, bedBand: '2+', wakeBand: '9-10', tags: ['headache', 'low_mood'], cancelledPlans: true }
    expect(checkRoughDay(full)).toEqual({ value: full, repaired: false })
  })

  it('drops a non-object, nulls bad answers, and keeps tags known, unique and in table order', () => {
    expect(checkRoughDay('x')).toEqual({ value: undefined, repaired: true })
    const res = checkRoughDay({ ...base, bedBand: '25', cancelledPlans: false, tags: ['poor_sleep', 'nope', 'headache', 'headache'] })
    expect(res.repaired).toBe(true)
    expect(res.value).toEqual({ ...base, tags: ['headache', 'poor_sleep'] })
    // A mere reordering is not a repair.
    expect(checkRoughDay({ ...base, tags: ['poor_sleep', 'headache'] }).repaired).toBe(false)
  })

  it('keeps a 不調日モード day with every answer null (not empty)', () => {
    const c = toDailyContent({ date: '2026-12-17', roughDay: base })
    expect(c.roughDay).toEqual(base)
    expect(isContentEmpty(c)).toBe(false)
  })
})

describe('applyRoughPatch', () => {
  it('changes only what was tapped, and never enteredAt/enteredLate of an existing value', () => {
    const current = { ...base, tags: ['fatigue' as const], wakeBand: '8' as const }
    const created = { ...base, enteredAt: 'other', enteredLate: true }
    const out = applyRoughPatch(current, created, { tagOn: 'headache', bedBand: '1' })
    expect(out).toEqual({ ...current, bedBand: '1', tags: ['headache', 'fatigue'] })
    expect(applyRoughPatch(out, created, { tagOff: 'fatigue', bedBand: null }).tags).toEqual(['headache'])
    expect(applyRoughPatch(undefined, created, {})).toEqual(created)
  })
})

describe('newRoughDay', () => {
  it('is late only when saved after the page date (device calendar, 0:00)', () => {
    expect(newRoughDay('2026-12-17', new Date(2026, 11, 17, 23, 59)).enteredLate).toBe(false)
    expect(newRoughDay('2026-12-17', new Date(2026, 11, 18, 0, 1)).enteredLate).toBe(true)
  })
})

describe('summary and sign tags', () => {
  it('reads 体調・tags in table order・休んだ', () => {
    expect(roughDaySummary({ ...base, tags: ['headache', 'fatigue'], cancelledPlans: true }, 2)).toBe('体調2・頭痛・だるさ・休んだ')
    expect(roughDaySummary(base, 2)).toBe('体調2')
    expect(roughDaySummary(base, undefined)).toBe('')
  })

  it('allows the three sign-only tags in 振り返り', () => {
    expect(normalizeSignTags(['avoid_people', 'headache', 'x'])).toEqual(['headache', 'avoid_people'])
  })
})
