import type { RecoveryReviewRecord, StoryTimeSlot } from '@/db/types'
import { normalizeSignTags } from './roughDay'
import { isStoryTimeSlot } from './storyEntry'

// 振り返り (spec 更新履歴 2026-12-29「振り返りの入力画面」). Pure helpers
// shared by the editor, the DB layer and the import.

/** The editable answers (strings as typed; '' = not entered). */
export interface RecoveryReviewForm {
  onsetDate: string
  onsetTimeSlot: StoryTimeSlot | null
  signTags: RecoveryReviewRecord['signTags']
  signs: string
  restActivities: string
  recoveryTriggers: string
  nextTime: string
  externalClues: string
}

export const TEXT_FIELDS = ['signs', 'restActivities', 'recoveryTriggers', 'nextTime', 'externalClues'] as const

export type ReviewAnswers = Omit<RecoveryReviewRecord, 'id' | 'periodStart' | 'periodEnd' | 'createdAt' | 'updatedAt'>

export const EMPTY_FORM: RecoveryReviewForm = {
  onsetDate: '',
  onsetTimeSlot: null,
  signTags: [],
  signs: '',
  restActivities: '',
  recoveryTriggers: '',
  nextTime: '',
  externalClues: '',
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function text(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t === '' ? null : t
}

/** Storage form of the answers: trimmed, '' -> null, onset never after periodEnd. */
export function answersFrom(raw: Record<string, unknown>, periodEnd: string): { answers: ReviewAnswers; onsetDropped: boolean } {
  let onsetDate = typeof raw.onsetDate === 'string' && DATE_RE.test(raw.onsetDate) ? raw.onsetDate : null
  let onsetDropped = false
  if (onsetDate !== null && onsetDate > periodEnd) {
    onsetDate = null
    onsetDropped = true
  }
  return {
    answers: {
      onsetDate,
      onsetTimeSlot: isStoryTimeSlot(raw.onsetTimeSlot) ? raw.onsetTimeSlot : null,
      signTags: normalizeSignTags(raw.signTags),
      signs: text(raw.signs),
      restActivities: text(raw.restActivities),
      recoveryTriggers: text(raw.recoveryTriggers),
      nextTime: text(raw.nextTime),
      externalClues: text(raw.externalClues),
    },
    onsetDropped,
  }
}

export function hasAnyAnswer(a: ReviewAnswers): boolean {
  return (
    a.onsetDate !== null ||
    a.onsetTimeSlot !== null ||
    a.signTags.length > 0 ||
    TEXT_FIELDS.some((k) => a[k] !== null)
  )
}

export function formFrom(r: ReviewAnswers): RecoveryReviewForm {
  return {
    onsetDate: r.onsetDate ?? '',
    onsetTimeSlot: r.onsetTimeSlot,
    signTags: [...r.signTags],
    signs: r.signs ?? '',
    restActivities: r.restActivities ?? '',
    recoveryTriggers: r.recoveryTriggers ?? '',
    nextTime: r.nextTime ?? '',
    externalClues: r.externalClues ?? '',
  }
}
