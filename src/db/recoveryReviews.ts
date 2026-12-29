import { db } from './schema'
import type { RecoveryReviewRecord } from './types'
import { answersFrom, hasAnyAnswer, type RecoveryReviewForm } from '@/lib/recoveryReview'
import { overlappingReview, type DateSpan } from '@/lib/roughPeriods'
import { sameValue } from '@/lib/sameValue'

// 振り返り (spec 更新履歴 2026-12-29).

export function listRecoveryReviews(): Promise<RecoveryReviewRecord[]> {
  return db.recoveryReviews.toArray()
}

export function getRecoveryReview(id: string): Promise<RecoveryReviewRecord | undefined> {
  return db.recoveryReviews.get(id)
}

export class ReviewOverlapError extends Error {
  constructor() {
    super('ほかの振り返りと期間が重なるため保存できませんでした。')
    this.name = 'ReviewOverlapError'
  }
}

export interface SaveReviewInput {
  /** Decided when the draft was created, so a retried save never makes a second row. */
  id: string
  period: DateSpan
  form: RecoveryReviewForm
}

/**
 * Creates or updates one review. Refuses (ReviewOverlapError) when another
 * review on this device already covers part of the period (spec: 期間が重なる
 * 振り返りは作らせない); overlaps arriving by sync are tolerated elsewhere.
 * An existing review gets only its changed fields written. Returns false when
 * there is nothing to save (no answer at all).
 */
export async function saveRecoveryReview({ id, period, form }: SaveReviewInput, now: Date = new Date()): Promise<boolean> {
  const { answers } = answersFrom(form as unknown as Record<string, unknown>, period.end)
  if (!hasAnyAnswer(answers)) return false
  const nowIso = now.toISOString()
  await db.transaction('rw', db.recoveryReviews, async () => {
    const all = await db.recoveryReviews.toArray()
    if (overlappingReview(period, id, all)) throw new ReviewOverlapError()
    const existing = all.find((r) => r.id === id)
    if (!existing) {
      const rec: RecoveryReviewRecord = {
        id,
        periodStart: period.start,
        periodEnd: period.end,
        createdAt: nowIso,
        updatedAt: nowIso,
        ...answers,
      }
      await db.recoveryReviews.put(rec)
      return
    }
    const next: Record<string, unknown> = { periodStart: period.start, periodEnd: period.end, ...answers }
    const changes: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(next)) {
      if (!sameValue((existing as unknown as Record<string, unknown>)[k], v)) changes[k] = v
    }
    if (Object.keys(changes).length === 0) return
    await db.recoveryReviews.update(id, { ...changes, updatedAt: nowIso })
  })
  return true
}
