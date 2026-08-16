import { db } from './schema'
import type { ReviewInsightRecord } from './types'

function insightId(periodKey: string): string {
  return `WEEKLY_${periodKey}`
}

// nullは「この週にはまだ生成されていない」という正常な状態、undefinedは
// useLiveQueryのクエリ未解決（読み込み中）。両者を明確に区別する。
export async function getReviewInsight(periodKey: string): Promise<ReviewInsightRecord | null> {
  const existing = await db.reviewInsights.get(insightId(periodKey))
  return existing ?? null
}

export async function saveReviewInsight(
  periodKey: string,
  data: {
    recurringMistakes: string
    improvements: string
    nextWeekFocus: string
    edited: boolean
    generatedAt?: string
  },
): Promise<void> {
  const existing = await db.reviewInsights.get(insightId(periodKey))
  await db.reviewInsights.put({
    insightId: insightId(periodKey),
    periodType: 'WEEKLY',
    periodKey,
    recurringMistakes: data.recurringMistakes,
    improvements: data.improvements,
    nextWeekFocus: data.nextWeekFocus,
    generatedAt: data.generatedAt ?? existing?.generatedAt ?? new Date().toISOString(),
    edited: data.edited,
  })
}
