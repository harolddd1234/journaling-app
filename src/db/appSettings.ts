import { db } from './schema'
import {
  HABIT_LIMIT_DEFAULT,
  HABIT_LIMIT_MAX,
  IMPROVEMENT_METRICS_LIMIT_DEFAULT,
  IMPROVEMENT_METRICS_LIMIT_MAX,
  SLEEP_BEDTIME_THRESHOLD_DEFAULT,
  SLEEP_WAKETIME_THRESHOLD_DEFAULT,
} from '@/lib/constants'
import { customFlagsForStorage, normalizeCustomFlagLabels, normalizeCustomFlags } from '@/lib/customFlags'
import { currentWeekKey } from '@/lib/week'
import { todayStr } from '@/lib/date'
import { DAILY_MESSAGES } from '@/lib/dailyMessages'
import { pickDailyMessage } from '@/lib/dailyMessageSelection'
import type { AppSettingsRecord, CustomFlagLabel, PvtSlot } from './types'
import { nextDismissed, pvtMaxStimuliOf } from '@/lib/pvt'
import { checkAutoCreatePaused, joiningBlocksWrites } from './syncGate'

const SETTINGS_ID = 'app' as const

const DEFAULT_SETTINGS: Omit<AppSettingsRecord, 'updatedAt'> = {
  id: SETTINGS_ID,
  habitTrackerLimit: HABIT_LIMIT_DEFAULT,
  improvementMetricsLimit: IMPROVEMENT_METRICS_LIMIT_DEFAULT,
  customFlagLabels: normalizeCustomFlagLabels(undefined),
  sleepBedTimeThreshold: SLEEP_BEDTIME_THRESHOLD_DEFAULT,
  sleepWakeTimeThreshold: SLEEP_WAKETIME_THRESHOLD_DEFAULT,
}

function clamp(n: number, max: number): number {
  return Math.min(max, Math.max(1, Math.round(n)))
}

export async function getAppSettings(): Promise<AppSettingsRecord> {
  const record = await db.appSettings.get(SETTINGS_ID)
  if (record === undefined) return { ...DEFAULT_SETTINGS, updatedAt: new Date(0).toISOString() }
  // Missing fields were filled by the reading hook (readDefaults.ts). The
  // limits are clamped on read too: a field-level save from elsewhere (or an
  // older row) never passed through this device's clamp.
  return {
    ...record,
    habitTrackerLimit: clamp(record.habitTrackerLimit, HABIT_LIMIT_MAX),
    improvementMetricsLimit: clamp(record.improvementMetricsLimit, IMPROVEMENT_METRICS_LIMIT_MAX),
    customFlagLabels: normalizeCustomFlagLabels(record.customFlagLabels),
    ...(record.pvtMaxStimuli !== undefined ? { pvtMaxStimuli: pvtMaxStimuliOf(record.pvtMaxStimuli) } : {}),
  }
}

// Field-level (クラウド同期 段階③): writes only the given fields with upsert,
// so a setting changed on another device meanwhile isn't overwritten by this
// device's stale copy of the whole row. A missing row is created holding just
// these fields; the rest read as defaults.
export async function updateAppSettings(
  patch: Partial<Omit<AppSettingsRecord, 'id' | 'updatedAt' | 'customFlagLabels'>>,
): Promise<void> {
  const changes: Partial<AppSettingsRecord> = { ...patch, updatedAt: new Date().toISOString() }
  if (patch.habitTrackerLimit !== undefined) changes.habitTrackerLimit = clamp(patch.habitTrackerLimit, HABIT_LIMIT_MAX)
  if (patch.improvementMetricsLimit !== undefined) {
    changes.improvementMetricsLimit = clamp(patch.improvementMetricsLimit, IMPROVEMENT_METRICS_LIMIT_MAX)
  }
  if (patch.pvtMaxStimuli !== undefined) changes.pvtMaxStimuli = pvtMaxStimuliOf(patch.pvtMaxStimuli)
  await db.appSettings.upsert(SETTINGS_ID, changes)
}

// True when the weekly export reminder hasn't been shown yet this ISO week
// (src/lib/week.ts, Monday-start). Not tied to Monday specifically: the
// first monthly-page view within a week where lastExportPromptWeekKey
// doesn't match counts (App.tsx gates it on view === 'monthly'), mirroring
// the soft reminder banner's launch-based (not strict-calendar-date) checks.
export function shouldPromptWeeklyExport(
  settings: Pick<AppSettingsRecord, 'lastExportPromptWeekKey'>,
  nowWeekKey: string = currentWeekKey(),
): boolean {
  return settings.lastExportPromptWeekKey !== nowWeekKey
}

// Marks the current ISO week as prompted, whether the user exported or just
// dismissed the reminder — no snooze, so either action silences it until
// next week.
export async function markWeeklyExportPromptShown(): Promise<void> {
  await updateAppSettings({ lastExportPromptWeekKey: currentWeekKey() })
}

// 「今日のひとこと」を、appSettings.lastDailyMessageDateが今日と一致しない
// (=まだ今日ぶんを確定していない)場合にのみ選定して書き込む。一致する場合は
// 何もしない(同日中の再読み込みで結果がぶれないようにするための冪等ガード。
// ensureHabitsSeededと同じ「呼び出し側は毎回呼んでよく、内部で不要な書き込みを
// スキップする」設計)。
export async function ensureDailyMessageForToday(): Promise<void> {
  // Not before this device has received the cloud's settings (spec 段階③).
  if (await checkAutoCreatePaused()) return
  await db.transaction('rw', db.appSettings, async () => {
    // A join (「捨てて合わせる」) may have started since the check above.
    if (joiningBlocksWrites()) return
    const settings = await getAppSettings()
    const today = todayStr()
    if (settings.lastDailyMessageDate === today) return
    const picked = pickDailyMessage(today, DAILY_MESSAGES, settings.lastDailyMessageId)
    await updateAppSettings({ lastDailyMessageId: picked.id, lastDailyMessageDate: today })
  })
}

// 反応テストの促し (2026-12-16): closing the prompt for `slot` in any way
// (allDay = 今日はもう出さない). The whole object is one field.
export async function dismissPvtPrompt(slot: PvtSlot, allDay: boolean): Promise<void> {
  await db.transaction('rw', db.appSettings, async () => {
    if (joiningBlocksWrites()) return
    const settings = await getAppSettings()
    await updateAppSettings({ pvtPromptDismissed: nextDismissed(settings.pvtPromptDismissed, todayStr(), slot, allDay) })
  })
}

// Non-destructive per-slot visibility toggle. Unlike renameCustomFlag below,
// this never touches dailyPages data, so it can be applied instantly on
// click without a confirmation step.
export async function setCustomFlagFlags(
  slotIndex: number,
  patch: Partial<Pick<CustomFlagLabel, 'visible'>>,
): Promise<void> {
  const current = await getAppSettings()
  const labels = [...current.customFlagLabels]
  labels[slotIndex] = { ...labels[slotIndex], ...patch }
  // The whole array as one field: an index key path ("customFlagLabels.2")
  // risks the array arriving as an object elsewhere, as customFlags once did.
  await db.appSettings.upsert(SETTINGS_ID, { customFlagLabels: labels, updatedAt: new Date().toISOString() })
}

// How many daily records currently hold a value for this slot. Used to decide
// whether the destructive-change confirmation dialog is needed before a
// label edit, and to tell the user how much data is at stake.
export async function countCustomFlagEntries(slotIndex: number): Promise<number> {
  return db.dailyPages.filter((r) => normalizeCustomFlags(r.customFlags)[slotIndex] !== null).count()
}

// Renames a slot's label, optionally clearing every day's stored value for
// that slot. Both writes happen in one transaction so a rename can't succeed
// while leaving stale/half-cleared data (or vice versa) if something fails
// partway through.
export async function renameCustomFlag(slotIndex: number, label: string, clearData: boolean): Promise<void> {
  const trimmed = label.trim()
  await db.transaction('rw', db.appSettings, db.dailyPages, async () => {
    const current = await getAppSettings()
    const labels = [...current.customFlagLabels]
    const wasEmpty = labels[slotIndex].label.trim() === ''
    const nextVisible = trimmed === '' ? false : wasEmpty ? true : labels[slotIndex].visible
    labels[slotIndex] = { ...labels[slotIndex], label: trimmed, visible: nextVisible }
    await db.appSettings.upsert(SETTINGS_ID, { customFlagLabels: labels, updatedAt: new Date().toISOString() })

    if (clearData) {
      // bulkUpdate of just customFlags, not modify(fn): a function-modify is
      // recorded for sync as a whole-row write, which would overwrite edits
      // another device made to those days meanwhile.
      const rows = await db.dailyPages.filter((r) => r.customFlags !== undefined).toArray()
      const updates = rows.map((record) => {
        // Normalized (any old shape -> null-filled array) and dropped
        // (undefined = field removed) when no value is left, the same storage
        // form saveDailyPage writes.
        const flags = normalizeCustomFlags(record.customFlags)
        flags[slotIndex] = null
        return { key: record.date, changes: { customFlags: customFlagsForStorage(flags) } }
      })
      if (updates.length) await db.dailyPages.bulkUpdate(updates)
    }
  })
}
