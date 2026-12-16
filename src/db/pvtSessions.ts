import { db } from './schema'
import type { PvtSessionRecord } from './types'
import { addDays } from '@/lib/date'
import { isPracticeNext } from '@/lib/pvt'

// 反応時間テスト (2026-12-16, spec ◎反応時間テスト・◎PvtSessionRecord).
// A row is created once, when the test ends (completed or aborted), with add
// (never upsert). Later writes touch only isPractice/excluded, field by field.

/** The session minus isPractice, which is decided here from the stored rows. */
export type NewPvtSession = Omit<PvtSessionRecord, 'isPractice'>

/**
 * Adds a finished session. A completed one is practice while fewer than 3
 * completed, non-excluded sessions exist (both devices' rows, as far as this
 * device has received them). Already stored (same id): nothing is written.
 */
export async function addPvtSession(s: NewPvtSession): Promise<PvtSessionRecord> {
  return db.transaction('rw', db.pvtSessions, async () => {
    const existing = await db.pvtSessions.get(s.id)
    if (existing) return existing
    const all = await db.pvtSessions.toArray()
    const row: PvtSessionRecord = { ...s, isPractice: s.status === 'completed' && isPracticeNext(all) }
    await db.pvtSessions.add(row)
    return row
  })
}

export async function setPvtFlags(
  id: string,
  flags: Partial<Pick<PvtSessionRecord, 'isPractice' | 'excluded'>>,
): Promise<void> {
  await db.pvtSessions.update(id, { ...flags, updatedAt: new Date().toISOString() })
}

export function getPvtSessions(): Promise<PvtSessionRecord[]> {
  return db.pvtSessions.orderBy('startedAt').reverse().toArray()
}

/** Today's and yesterday's sessions: all the prompt check needs. */
export function getRecentPvtSessions(today: string): Promise<PvtSessionRecord[]> {
  return db.pvtSessions.where('date').between(addDays(today, -1), today, true, true).toArray()
}

// --- the in-progress draft ----------------------------------------------------
// iOS can freeze a page before an IndexedDB write issued on hide completes, so
// the running test also mirrors itself into localStorage (synchronous) after
// every trial. A draft left behind is saved as aborted ('unknown') on the next
// launch, unless its row made it into the DB after all.

export const PVT_DRAFT_KEY = 'journaling-app.pvtDraft'

export function writePvtDraft(s: NewPvtSession): void {
  try {
    localStorage.setItem(PVT_DRAFT_KEY, JSON.stringify(s))
  } catch {
    // storage full or unavailable: the hide-time save is the only path then
  }
}

export function clearPvtDraft(): void {
  try {
    localStorage.removeItem(PVT_DRAFT_KEY)
  } catch {
    // ignored
  }
}

export function readPvtDraft(): NewPvtSession | null {
  try {
    const raw = localStorage.getItem(PVT_DRAFT_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as NewPvtSession
    return typeof v?.id === 'string' && Array.isArray(v.trials) ? v : null
  } catch {
    return null
  }
}

/** On launch: save a leftover draft as an aborted session, then drop it. */
export async function recoverPvtDraft(): Promise<void> {
  const draft = readPvtDraft()
  if (!draft) return
  await addPvtSession({
    ...draft,
    status: 'aborted',
    abortReason: draft.abortReason ?? 'unknown',
    updatedAt: new Date().toISOString(),
  })
  clearPvtDraft()
}
