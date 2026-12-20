import { describe, expect, it } from 'vitest'
import { dbNameFor, demoInitialMonthId, IS_DEMO, isDemoDataStale } from './demo'
import { DEMO_BASE, isDemoBuild } from './demoBuild'
import { db } from '@/db/schema'

// Spec 更新履歴「◎ ポートフォリオ用のデモ版」
describe('production is unchanged', () => {
  it('is not the demo outside the demo build, and keeps the DB name', () => {
    expect(IS_DEMO).toBe(false)
    expect(db.name).toBe('journaling-app-db')
    expect(dbNameFor(false)).toBe('journaling-app-db')
  })

  it('names the demo DB apart (shared origin on GitHub Pages)', () => {
    expect(dbNameFor(true)).toBe('journaling-app-demo')
  })
})

describe('isDemoBuild', () => {
  it('is on for --mode demo or VITE_DEMO=1 only', () => {
    expect(isDemoBuild('demo', {})).toBe(true)
    expect(isDemoBuild('production', { VITE_DEMO: '1' })).toBe(true)
    expect(isDemoBuild('production', {})).toBe(false)
    expect(isDemoBuild('development', { VITE_DEMO: '0' })).toBe(false)
    expect(DEMO_BASE).toBe('/journaling-app/')
  })
})

describe('demoInitialMonthId', () => {
  it('opens on last month during days 1-6, else this month', () => {
    expect(demoInitialMonthId('2027-01-01')).toBe('2026-12')
    expect(demoInitialMonthId('2026-12-06')).toBe('2026-11')
    expect(demoInitialMonthId('2026-12-07')).toBe('2026-12')
    expect(demoInitialMonthId('2026-12-31')).toBe('2026-12')
  })
})

describe('isDemoDataStale', () => {
  it('is stale after more than 7 days', () => {
    expect(isDemoDataStale('2026-12-13', '2026-12-20')).toBe(false)
    expect(isDemoDataStale('2026-12-12', '2026-12-20')).toBe(true)
  })

  it('treats a missing or broken date as not stale', () => {
    expect(isDemoDataStale(null, '2026-12-20')).toBe(false)
    expect(isDemoDataStale('garbage', '2026-12-20')).toBe(false)
  })
})
