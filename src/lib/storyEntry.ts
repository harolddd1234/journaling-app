import { newId } from './id'
import type {
  StoryEntry,
  StoryRating,
  StoryRatingKey,
  StoryRatings,
  StoryStructured,
  StoryTimeSlot,
} from '@/db/types'
import { toDateStr } from './date'

// ストーリー日記の「出来事を記録」(2026-11-30). Definitions, text building and
// the single normalizer every read/save/import path goes through. See the
// spec's 更新履歴 2026-11-30 for the reasoning behind each rule.

// U+25FD + U+FE0F, fixed so the variation selector never drifts between saves.
export const STORY_MARK = '◽️'

export interface StoryTimeSlotDef {
  value: StoryTimeSlot
  label: string
  // Shown under the label on the button ('' = none).
  range: string
}

// Display order (3 columns x 2 rows on the form).
export const STORY_TIME_SLOTS = [
  { value: 'prevNight', label: '前夜', range: '' },
  { value: 'morning', label: '朝', range: '5–9' },
  { value: 'forenoon', label: '午前', range: '9–12' },
  { value: 'afternoon', label: '午後', range: '12–17' },
  { value: 'evening', label: '夕方以降', range: '17–翌5' },
  { value: 'other', label: 'その他', range: '' },
] as const satisfies readonly StoryTimeSlotDef[]

// Fails to compile when StoryTimeSlot gains a value missing from the list.
export const STORY_TIME_SLOTS_EXHAUSTIVE: [
  Exclude<StoryTimeSlot, (typeof STORY_TIME_SLOTS)[number]['value']>,
] extends [never]
  ? true
  : never = true

export interface StoryRatingFieldDef {
  key: StoryRatingKey
  // Form row label.
  label: string
  // Chip / text label.
  shortLabel: string
  direction: 'good' | 'bad'
  labels: Record<StoryRating, string>
}

// Grouped by direction (higher = better first, then higher = worse) so the
// meaning doesn't flip on every row. Chips and text use the same order.
export const STORY_RATING_FIELDS = [
  {
    key: 'focus',
    label: '集中度',
    shortLabel: '集中',
    direction: 'good',
    labels: { 1: '全然', 2: '低め', 3: '普通', 4: '高め', 5: '絶好調' },
  },
  {
    key: 'mood',
    label: '気分',
    shortLabel: '気分',
    direction: 'good',
    labels: { 1: '最悪', 2: '微妙', 3: '普通', 4: '良い', 5: '最高' },
  },
  {
    key: 'sleepiness',
    label: '眠気',
    shortLabel: '眠気',
    direction: 'bad',
    labels: { 1: 'なし', 2: '少し', 3: '眠い', 4: 'かなり眠い', 5: '耐えられない' },
  },
  {
    key: 'headache',
    label: '頭痛',
    shortLabel: '頭痛',
    direction: 'bad',
    labels: { 1: 'なし', 2: '軽い', 3: '中くらい', 4: '強い', 5: '動けない' },
  },
] as const satisfies readonly StoryRatingFieldDef[]

export const STORY_RATING_FIELDS_EXHAUSTIVE: [
  Exclude<StoryRatingKey, (typeof STORY_RATING_FIELDS)[number]['key']>,
] extends [never]
  ? true
  : never = true

export const STORY_RATING_OPTIONS: readonly StoryRating[] = [1, 2, 3, 4, 5]

export function isStoryTimeSlot(v: unknown): v is StoryTimeSlot {
  return STORY_TIME_SLOTS.some((s) => s.value === v)
}

export function isStoryRating(v: unknown): v is StoryRating {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5
}

export function newStoryId(): string {
  return newId('s')
}

export function timeSlotLabel(slot: StoryTimeSlot): string {
  return STORY_TIME_SLOTS.find((s) => s.value === slot)?.label ?? ''
}

/** Heading shown after ◽️: the slot name, or the free text for 'other'. */
export function storyHeading(s: Pick<StoryStructured, 'timeSlot' | 'otherLabel'>): string {
  if (s.timeSlot === 'other') return s.otherLabel?.trim() || 'その他'
  return timeSlotLabel(s.timeSlot)
}

/** Answered ratings in display order, e.g. [{ text: '集中2', word: '低め' }]. */
export function ratingParts(ratings: StoryRatings): { key: StoryRatingKey; text: string; word: string }[] {
  const out: { key: StoryRatingKey; text: string; word: string }[] = []
  for (const f of STORY_RATING_FIELDS) {
    const v = ratings[f.key]
    if (v === undefined) continue
    out.push({ key: f.key, text: `${f.shortLabel}${v}`, word: f.labels[v] })
  }
  return out
}

/** "集中2（低め）・眠気4（かなり眠い）", or '' when nothing is answered. */
export function formatRatings(ratings: StoryRatings): string {
  return ratingParts(ratings)
    .map((p) => `${p.text}（${p.word}）`)
    .join('・')
}

export function formatStoryText(s: StoryStructured): string {
  const lines = [`${STORY_MARK}${storyHeading(s)}`]
  const r = formatRatings(s.ratings)
  if (r !== '') lines.push(r)
  lines.push('【出来事】', s.event)
  if (s.insight) lines.push('【気づき】', s.insight)
  return lines.join('\n')
}

/**
 * Initial time slot for a new form. Today: from the clock (boundaries include
 * the start; 0:00-4:59 counts as 夕方以降). Any other day: 'other'.
 */
export function defaultTimeSlot(date: string, now: Date): StoryTimeSlot {
  if (date !== toDateStr(now)) return 'other'
  const h = now.getHours()
  if (h < 5) return 'evening'
  if (h < 9) return 'morning'
  if (h < 12) return 'forenoon'
  if (h < 17) return 'afternoon'
  return 'evening'
}

// --- normalization ------------------------------------------------------------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function trimmedOrUndefined(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim()
  return t === '' ? undefined : t
}

function sanitizeRatings(v: unknown): StoryRatings {
  const src = isPlainObject(v) ? v : {}
  const out: StoryRatings = {}
  for (const f of STORY_RATING_FIELDS) {
    const r = src[f.key]
    if (isStoryRating(r)) out[f.key] = r
  }
  return out
}

/** Valid structured data with trimmed fields, or null when it can't be one. */
export function sanitizeStructured(v: unknown, nowIso: string): StoryStructured | null {
  if (!isPlainObject(v)) return null
  if (!isStoryTimeSlot(v.timeSlot)) return null
  const event = trimmedOrUndefined(v.event)
  if (event === undefined) return null
  const otherLabel = v.timeSlot === 'other' ? trimmedOrUndefined(v.otherLabel) : undefined
  const insight = trimmedOrUndefined(v.insight)
  const createdAt = typeof v.createdAt === 'string' && v.createdAt !== '' ? v.createdAt : nowIso
  const updatedAt = typeof v.updatedAt === 'string' && v.updatedAt !== '' ? v.updatedAt : createdAt
  return {
    timeSlot: v.timeSlot,
    ...(otherLabel !== undefined ? { otherLabel } : {}),
    ratings: sanitizeRatings(v.ratings),
    event,
    ...(insight !== undefined ? { insight } : {}),
    createdAt,
    updatedAt,
  }
}

export interface StoryNormalizeStats {
  /** Elements that were neither a string nor an entry object (dropped). */
  dropped: number
  /** Entries whose structured data was broken (kept as plain entries). */
  demoted: number
  /** Entry objects whose id was missing or duplicated (re-issued). */
  reIssuedIds: number
}

/**
 * The one normalizer for storyEntries, used on read, save and import. Accepts
 * the v9 shape (string[]), the v10 shape and any mix of the two: Dexie 4 lets
 * pre-v10 code (a cached PWA, another open tab) keep using a v10 DB, so either
 * shape can turn up anywhere. Plain texts are trimmed and empty ones dropped;
 * structured entries get their text rebuilt.
 */
export function normalizeStoryEntries(
  raw: unknown,
  nowIso: string = new Date().toISOString(),
): { entries: StoryEntry[]; stats: StoryNormalizeStats } {
  const stats: StoryNormalizeStats = { dropped: 0, demoted: 0, reIssuedIds: 0 }
  const entries: StoryEntry[] = []
  if (!Array.isArray(raw)) return { entries, stats }
  const seen = new Set<string>()

  function takeId(v: unknown): string {
    if (typeof v === 'string' && v !== '' && !seen.has(v)) {
      seen.add(v)
      return v
    }
    let id = newStoryId()
    while (seen.has(id)) id = newStoryId()
    seen.add(id)
    return id
  }

  for (const item of raw) {
    if (typeof item === 'string') {
      const text = item.trim()
      if (text !== '') entries.push({ id: takeId(undefined), text })
      continue
    }
    if (!isPlainObject(item)) {
      stats.dropped++
      continue
    }
    const hadStructured = item.structured !== undefined && item.structured !== null
    const structured = hadStructured ? sanitizeStructured(item.structured, nowIso) : null
    if (structured === null && typeof item.text !== 'string') {
      stats.dropped++
      continue
    }
    if (typeof item.id !== 'string' || item.id === '' || seen.has(item.id)) stats.reIssuedIds++
    const id = takeId(item.id)
    if (structured !== null) {
      entries.push({ id, text: formatStoryText(structured), structured })
      continue
    }
    if (hadStructured) stats.demoted++
    const text = (item.text as string).trim()
    if (text !== '') entries.push({ id, text })
  }
  return { entries, stats }
}

// --- the 「出来事を記録」 form draft ---------------------------------------------

export interface StoryDraft {
  /** Daily page the draft belongs to. */
  date: string
  /** 'new' appends (or replaces its own id), 'edit' only replaces. */
  mode: 'new' | 'edit'
  /** Decided when the form opens, so committing twice can't duplicate. */
  id: string
  timeSlot: StoryTimeSlot
  otherLabel: string
  event: string
  insight: string
  ratings: StoryRatings
}

export function newDraft(date: string, now: Date): StoryDraft {
  return {
    date,
    mode: 'new',
    id: newStoryId(),
    timeSlot: defaultTimeSlot(date, now),
    otherLabel: '',
    event: '',
    insight: '',
    ratings: {},
  }
}

export function draftFromEntry(entry: StoryEntry, date: string): StoryDraft | null {
  const s = entry.structured
  if (!s) return null
  return {
    date,
    mode: 'edit',
    id: entry.id,
    timeSlot: s.timeSlot,
    otherLabel: s.otherLabel ?? '',
    event: s.event,
    insight: s.insight ?? '',
    ratings: { ...s.ratings },
  }
}

/** Required fields present (time slot always has a value; event non-blank). */
export function isDraftCommittable(d: StoryDraft): boolean {
  return d.event.trim() !== ''
}

/** Nothing typed or chosen beyond the defaults. */
export function isDraftEmpty(d: StoryDraft): boolean {
  return (
    d.event.trim() === '' &&
    d.insight.trim() === '' &&
    d.otherLabel.trim() === '' &&
    Object.keys(d.ratings).length === 0
  )
}

function sameRatings(a: StoryRatings, b: StoryRatings): boolean {
  return STORY_RATING_FIELDS.every((f) => a[f.key] === b[f.key])
}

function sameContent(a: StoryStructured, b: StoryStructured): boolean {
  return (
    a.timeSlot === b.timeSlot &&
    a.otherLabel === b.otherLabel &&
    a.event === b.event &&
    a.insight === b.insight &&
    sameRatings(a.ratings, b.ratings)
  )
}

/** True when an edit draft would change nothing in its entry. */
export function draftMatchesEntry(d: StoryDraft, entry: StoryEntry): boolean {
  if (!entry.structured) return false
  const s = sanitizeStructured({ ...d, createdAt: 'x' }, 'x')
  return s !== null && sameContent(s, entry.structured)
}

/** "集中4・気分3" for the collapsed 「このときの状態」 row, or '' when nothing is answered. */
export function formatRatingsShort(ratings: StoryRatings): string {
  return ratingParts(ratings)
    .map((p) => p.text)
    .join('・')
}

export type DraftLeaveAction = 'discard' | 'commit' | 'blocked'

/**
 * How to put away the open form before another one opens (spec 更新履歴
 * 2026-12-25): untouched → 'discard', event filled → 'commit', anything else
 * typed without an event → 'blocked' (the user is asked). Decided by whether
 * the id is already in the list, not by `mode`: on hide a committed new draft
 * turns into an edit of its entry.
 */
export function draftLeaveAction(d: StoryDraft, entries: readonly StoryEntry[]): DraftLeaveAction {
  const entry = entries.find((e) => e.id === d.id)
  if (entry !== undefined) {
    if (draftMatchesEntry(d, entry)) return 'discard'
    return isDraftCommittable(d) ? 'commit' : 'blocked'
  }
  // An edit whose entry is gone: nothing to save it into.
  if (d.mode === 'edit' || isDraftEmpty(d)) return 'discard'
  return isDraftCommittable(d) ? 'commit' : 'blocked'
}

/**
 * Commit a draft into the entry list by id. Returns the same array (by
 * reference) when nothing changes: not committable, an edit of an entry that
 * no longer exists (never resurrect a deleted one), or an edit with no change.
 */
export function applyDraft(entries: StoryEntry[], d: StoryDraft, now: Date): StoryEntry[] {
  const nowIso = now.toISOString()
  const idx = entries.findIndex((e) => e.id === d.id)
  const existing = idx === -1 ? undefined : entries[idx]
  const createdAt = existing?.structured?.createdAt ?? nowIso
  const structured = sanitizeStructured({ ...d, createdAt, updatedAt: nowIso }, nowIso)
  if (structured === null) return entries
  if (existing === undefined) {
    if (d.mode === 'edit') return entries
    return [...entries, { id: d.id, text: formatStoryText(structured), structured }]
  }
  if (existing.structured && sameContent(existing.structured, structured)) return entries
  const next = [...entries]
  next[idx] = { id: d.id, text: formatStoryText(structured), structured }
  return next
}
