import { normalizeSignTags } from './roughDay'
import type { RecoveryReviewForm } from './recoveryReview'
import type { DateSpan } from './roughPeriods'
import { isStoryTimeSlot } from './storyEntry'

// An unsaved 振り返り (spec 更新履歴 2026-12-29「下書き」): kept on this
// device only, never exported, restored the next time the same review (or the
// same unreviewed chunk) is opened. Every access is wrapped, like the story
// draft: losing a draft must never break the screen.

const PREFIX = 'journaling-app.recoveryDraft.'

export interface RecoveryDraft {
  /** The review id this save will write (decided when the draft was made). */
  id: string
  /** The period it will be saved with (an 「含める」 choice widens it). */
  period: DateSpan
  form: RecoveryReviewForm
}

/** `edit:<review id>` or `new:<start>:<end>` (an unreviewed chunk). */
export type DraftKey = string

export function draftKeyForEdit(id: string): DraftKey {
  return `edit:${id}`
}

export function draftKeyForChunk(chunk: DateSpan): DraftKey {
  return `new:${chunk.start}:${chunk.end}`
}

export function saveRecoveryDraft(key: DraftKey, d: RecoveryDraft): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(d))
  } catch {
    // ignored
  }
}

export function clearRecoveryDraft(key: DraftKey): void {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // ignored
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')

export function loadRecoveryDraft(key: DraftKey): RecoveryDraft | null {
  let raw: string | null
  try {
    raw = localStorage.getItem(PREFIX + key)
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    const v = JSON.parse(raw) as Record<string, unknown>
    const period = v.period as Record<string, unknown> | undefined
    const form = (v.form ?? {}) as Record<string, unknown>
    if (typeof v.id !== 'string' || !period || typeof period.start !== 'string' || typeof period.end !== 'string') return null
    return {
      id: v.id,
      period: { start: period.start, end: period.end },
      form: {
        onsetDate: str(form.onsetDate),
        onsetTimeSlot: isStoryTimeSlot(form.onsetTimeSlot) ? form.onsetTimeSlot : null,
        signTags: normalizeSignTags(form.signTags),
        signs: str(form.signs),
        restActivities: str(form.restActivities),
        recoveryTriggers: str(form.recoveryTriggers),
        nextTime: str(form.nextTime),
        externalClues: str(form.externalClues),
      },
    }
  } catch {
    return null
  }
}
