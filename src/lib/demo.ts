// ポートフォリオ用のデモ版 (2026-12-20, spec 更新履歴「◎ ポートフォリオ用のデモ版」).
// Only the small decisions the regular app code needs live here; the demo's
// data, banner and side panel are in src/demo/ and are loaded only when
// __DEMO__ is true, so they never reach the production bundle.
import { addMonths, toMonthId } from './date'

/**
 * Replaced at build time by vite.config.ts (true only in the demo build).
 * Call sites that load demo code test `__DEMO__` directly, so the bundler
 * drops those branches (and their chunks) from the production build.
 */
export const IS_DEMO: boolean = __DEMO__

export const PRODUCTION_DB_NAME = 'journaling-app-db'
export const DEMO_DB_NAME = 'journaling-app-demo'

/** The demo shares its origin (harolddd1234.github.io) with other apps. */
export function dbNameFor(isDemo: boolean): string {
  return isDemo ? DEMO_DB_NAME : PRODUCTION_DB_NAME
}

/** Every key this app writes to localStorage starts with this. */
export const LOCAL_STORAGE_PREFIX = 'journaling-app.'

/** Date (YYYY-MM-DD) the demo data was put in. Display only. */
export const DEMO_SEEDED_ON_KEY = `${LOCAL_STORAGE_PREFIX}demoSeededOn`

export const DEMO_STALE_DAYS = 7

/**
 * The month the demo opens on: early in a month (day 1-6) this month's page
 * is nearly empty, so the previous month is shown first.
 */
export function demoInitialMonthId(today: string): string {
  const day = Number(today.slice(8, 10))
  const thisMonth = toMonthId(today)
  return day < 7 ? addMonths(thisMonth, -1) : thisMonth
}

/** More than DEMO_STALE_DAYS days since the data was put in. Unknown = not stale. */
export function isDemoDataStale(seededOn: string | null, today: string): boolean {
  if (seededOn === null || !/^\d{4}-\d{2}-\d{2}$/.test(seededOn)) return false
  const days = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${seededOn}T00:00:00Z`)) / 86_400_000
  return days > DEMO_STALE_DAYS
}
