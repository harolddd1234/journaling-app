import { db } from './schema'
import { exportTables } from './export'
import { getAppSettings } from './appSettings'
import {
  HABIT_LIMIT_DEFAULT,
  IMPROVEMENT_METRICS_LIMIT_DEFAULT,
  SLEEP_BEDTIME_THRESHOLD_DEFAULT,
  SLEEP_WAKETIME_THRESHOLD_DEFAULT,
} from '@/lib/constants'
import { normalizeCustomFlagLabels } from '@/lib/customFlags'
import { sameValue } from '@/lib/sameValue'
import type { HabitRecord } from './types'

// 端末内の記録 (クラウド同期 段階④): what the login 三択 shows, and the wipe
// done by 「捨てて合わせる」.

export interface LocalRecordsSummary {
  /** Anything the user wrote or set on this device. */
  hasRecords: boolean
  dailyCount: number
  /** Latest dailyPages date (YYYY-MM-DD), if any. */
  latestDate: string | undefined
  /** Records other than daily pages (monthly goals, schedule, habits, settings...). */
  hasOtherRecords: boolean
}

function habitHasContent(h: HabitRecord): boolean {
  return Boolean(h.name || h.category || h.attackCriteria || h.defenseCriteria || h.active)
}

/**
 * Empty habit slots (seeded automatically) and default app settings don't
 * count. Neither do the fields the app writes on its own (the daily message,
 * the weekly export reminder, updatedAt).
 */
export async function summarizeLocalRecords(): Promise<LocalRecordsSummary> {
  return db.transaction('r', exportTables(), async () => {
    const [dailyCount, lastDaily, monthly, results, patterns, days, readingNotes, pvtSessions, reviews, habits, settingsRow] =
      await Promise.all([
        db.dailyPages.count(),
        db.dailyPages.orderBy('date').last(),
        db.monthlyPages.count(),
        db.habitResults.count(),
        db.schedulePatterns.count(),
        db.scheduleDays.count(),
        db.readingNotes.count(),
        db.pvtSessions.count(),
        db.recoveryReviews.count(),
        db.habits.toArray(),
        db.appSettings.get('app'),
      ])
    let settingsChanged = false
    if (settingsRow !== undefined) {
      const s = await getAppSettings()
      settingsChanged =
        s.habitTrackerLimit !== HABIT_LIMIT_DEFAULT ||
        s.improvementMetricsLimit !== IMPROVEMENT_METRICS_LIMIT_DEFAULT ||
        s.sleepBedTimeThreshold !== SLEEP_BEDTIME_THRESHOLD_DEFAULT ||
        s.sleepWakeTimeThreshold !== SLEEP_WAKETIME_THRESHOLD_DEFAULT ||
        s.pvtPromptEnabled === false ||
        !sameValue(s.customFlagLabels, normalizeCustomFlagLabels(undefined))
    }
    const hasOtherRecords =
      monthly > 0 ||
      results > 0 ||
      patterns > 0 ||
      days > 0 ||
      readingNotes > 0 ||
      pvtSessions > 0 ||
      reviews > 0 ||
      habits.some(habitHasContent) ||
      settingsChanged
    return {
      hasRecords: dailyCount > 0 || hasOtherRecords,
      dailyCount,
      latestDate: lastDaily?.date,
      hasOtherRecords,
    }
  })
}

/**
 * Empties the synced tables (every exported table) in one transaction and
 * checks they are empty before committing (throws otherwise, rolling back). _importSnapshots is
 * kept. Run only while logged out: then the addon doesn't record these
 * deletes for sync, so the cloud's data is untouched.
 */
export async function clearSyncedTables(): Promise<void> {
  const tables = exportTables()
  await db.transaction('rw', tables, async () => {
    for (const t of tables) await t.clear()
    const counts = await Promise.all(tables.map((t) => t.count()))
    if (counts.some((c) => c > 0)) throw new Error('端末内の記録を空にできませんでした')
  })
}
