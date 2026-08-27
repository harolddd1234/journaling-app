import { db } from './schema'
import {
  HABIT_LIMIT_DEFAULT,
  HABIT_LIMIT_MAX,
  IMPROVEMENT_METRICS_LIMIT_DEFAULT,
  IMPROVEMENT_METRICS_LIMIT_MAX,
} from '@/lib/constants'
import type { AppSettingsRecord } from './types'

const SETTINGS_ID = 'app' as const

const DEFAULT_SETTINGS: Omit<AppSettingsRecord, 'updatedAt'> = {
  id: SETTINGS_ID,
  habitTrackerLimit: HABIT_LIMIT_DEFAULT,
  improvementMetricsLimit: IMPROVEMENT_METRICS_LIMIT_DEFAULT,
  medicationTrackingEnabled: true,
}

function clamp(n: number, max: number): number {
  return Math.min(max, Math.max(1, Math.round(n)))
}

export async function getAppSettings(): Promise<AppSettingsRecord> {
  const record = await db.appSettings.get(SETTINGS_ID)
  return record ?? { ...DEFAULT_SETTINGS, updatedAt: new Date(0).toISOString() }
}

export async function updateAppSettings(
  patch: Partial<Omit<AppSettingsRecord, 'id' | 'updatedAt'>>,
): Promise<void> {
  const current = await getAppSettings()
  const next: AppSettingsRecord = { ...current, ...patch, updatedAt: new Date().toISOString() }
  next.habitTrackerLimit = clamp(next.habitTrackerLimit, HABIT_LIMIT_MAX)
  next.improvementMetricsLimit = clamp(next.improvementMetricsLimit, IMPROVEMENT_METRICS_LIMIT_MAX)
  await db.appSettings.put(next)
}
