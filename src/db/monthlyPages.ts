import { db } from './schema'
import { MAX_TOP_GOALS } from '@/lib/constants'
import type { GoalItem, ImprovementMetric, MonthlyPageRecord } from './types'

function emptyMonthlyPage(monthId: string): MonthlyPageRecord {
  return {
    monthId,
    goals: [],
    topGoalIds: [],
    improvementMetrics: [],
    updatedAt: new Date().toISOString(),
  }
}

// Pure read for use inside useLiveQuery (which runs the querier in a
// read-only transaction). Synthesizes a default in-memory record instead of
// writing one, so it never throws Dexie's ReadOnlyError. A row holding only
// some fields (field-level saves) is filled by the reading hook.
//
// There is no ensureMonthlyPage any more (クラウド同期 段階③): creating an
// empty row on open let two devices each create one, and the later one
// would wipe the other's goals once synced. The writers below upsert instead.
export async function getMonthlyPage(monthId: string): Promise<MonthlyPageRecord> {
  const existing = await db.monthlyPages.get(monthId)
  return existing ?? emptyMonthlyPage(monthId)
}

export async function updateGoals(monthId: string, goals: GoalItem[]): Promise<void> {
  await db.transaction('rw', db.monthlyPages, async () => {
    const page = await getMonthlyPage(monthId)
    const validIds = new Set(goals.map((g) => g.id))
    const topGoalIds = page.topGoalIds.filter((id) => validIds.has(id))
    await db.monthlyPages.upsert(monthId, {
      goals,
      ...(topGoalIds.length !== page.topGoalIds.length ? { topGoalIds } : {}),
      updatedAt: new Date().toISOString(),
    })
  })
}

// Patches a single goal's detail fields without touching the rest of the
// array, unlike updateGoals (full-array replace). Keeping the two separate
// avoids a race where a stale full-array write from one caller clobbers a
// concurrent single-field edit from the other.
export async function updateGoalDetail(
  monthId: string,
  goalId: string,
  patch: { detailText?: string; achievementLevel?: number },
): Promise<void> {
  await db.transaction('rw', db.monthlyPages, async () => {
    const page = await getMonthlyPage(monthId)
    const goals = page.goals.map((g) => (g.id === goalId ? { ...g, ...patch } : g))
    await db.monthlyPages.upsert(monthId, {
      goals,
      updatedAt: new Date().toISOString(),
    })
  })
}

export async function setTopGoals(monthId: string, topGoalIds: string[]): Promise<void> {
  const bounded = topGoalIds.slice(0, MAX_TOP_GOALS)
  await db.monthlyPages.upsert(monthId, {
    topGoalIds: bounded,
    updatedAt: new Date().toISOString(),
  })
}

export async function updateImprovementMetrics(
  monthId: string,
  improvementMetrics: ImprovementMetric[],
): Promise<void> {
  await db.monthlyPages.upsert(monthId, {
    improvementMetrics,
    updatedAt: new Date().toISOString(),
  })
}
