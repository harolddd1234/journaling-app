import { isStoryTimeSlot, sanitizeStructured, type StoryDraft } from './storyEntry'

// Per-date backup of an unfinished 「出来事を記録」 form, so text typed into it
// survives the page being killed or left before it could be committed. Device
// local only (localStorage), never exported: it is a draft, not a record.
// Every access is wrapped: storage can be unavailable (private mode, quota)
// and losing the backup must never break the daily page.

const PREFIX = 'journaling-app.storyDraft.'

export function saveStoredDraft(d: StoryDraft): void {
  try {
    localStorage.setItem(PREFIX + d.date, JSON.stringify(d))
  } catch {
    // ignored
  }
}

export function clearStoredDraft(date: string): void {
  try {
    localStorage.removeItem(PREFIX + date)
  } catch {
    // ignored
  }
}

export function loadStoredDraft(date: string): StoryDraft | null {
  let raw: string | null
  try {
    raw = localStorage.getItem(PREFIX + date)
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    const v = JSON.parse(raw) as Partial<StoryDraft>
    if (
      v.date !== date ||
      (v.mode !== 'new' && v.mode !== 'edit') ||
      typeof v.id !== 'string' ||
      v.id === '' ||
      !isStoryTimeSlot(v.timeSlot)
    ) {
      throw new Error('bad draft')
    }
    // Reuse the structured sanitizer for ratings (drops out-of-range values).
    const ratings = sanitizeStructured({ timeSlot: v.timeSlot, event: 'x', ratings: v.ratings }, '')?.ratings ?? {}
    return {
      date,
      mode: v.mode,
      id: v.id,
      timeSlot: v.timeSlot,
      otherLabel: typeof v.otherLabel === 'string' ? v.otherLabel : '',
      event: typeof v.event === 'string' ? v.event : '',
      insight: typeof v.insight === 'string' ? v.insight : '',
      ratings,
    }
  } catch {
    clearStoredDraft(date)
    return null
  }
}
