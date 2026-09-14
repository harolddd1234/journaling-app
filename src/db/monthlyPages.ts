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
// writing one, so it never throws Dexie's ReadOnlyError.
export async function getMonthlyPage(monthId: string): Promise<MonthlyPageRecord> {
  const existing = await db.monthlyPages.get(monthId)
  return existing ?? emptyMonthlyPage(monthId)
}

// Write-if-missing. Call outside of useLiveQuery (e.g. in a useEffect) so
// later `.update()` calls always have a row to target.
export async function ensureMonthlyPage(monthId: string): Promise<void> {
  const existing = await db.monthlyPages.get(monthId)
  if (!existing) {
    await db.monthlyPages.put(emptyMonthlyPage(monthId))
  }
}

export async function updateGoals(monthId: string, goals: GoalItem[]): Promise<void> {
  await ensureMonthlyPage(monthId)
  const page = await getMonthlyPage(monthId)
  const validIds = new Set(goals.map((g) => g.id))
  const topGoalIds = page.topGoalIds.filter((id) => validIds.has(id))
  await db.monthlyPages.update(monthId, {
    goals,
    topGoalIds,
    updatedAt: new Date().toISOString(),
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
  await ensureMonthlyPage(monthId)
  const page = await getMonthlyPage(monthId)
  const goals = page.goals.map((g) => (g.id === goalId ? { ...g, ...patch } : g))
  await db.monthlyPages.update(monthId, {
    goals,
    updatedAt: new Date().toISOString(),
  })
}

export async function setTopGoals(monthId: string, topGoalIds: string[]): Promise<void> {
  await ensureMonthlyPage(monthId)
  const bounded = topGoalIds.slice(0, MAX_TOP_GOALS)
  await db.monthlyPages.update(monthId, {
    topGoalIds: bounded,
    updatedAt: new Date().toISOString(),
  })
}

export async function updateImprovementMetrics(
  monthId: string,
  improvementMetrics: ImprovementMetric[],
): Promise<void> {
  await ensureMonthlyPage(monthId)
  await db.monthlyPages.update(monthId, {
    improvementMetrics,
    updatedAt: new Date().toISOString(),
  })
}
