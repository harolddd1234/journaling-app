import type { HealthLogFields, RoughDay, StoryEntry } from '@/db/types'
import { customFlagsForStorage } from './customFlags'
import { HEALTH_LOG_KEYS, applyCaffeineRules, isHealthLogEmpty, pickHealthLogFields, type HealthLogKey } from './healthLog'
import { normalizeStoryEntries } from './storyEntry'
import { normalizeRoughDay } from './roughDay'
import { sameValue } from './sameValue'

// Field-level saving of a daily page and telling our own saves apart from
// another device's (クラウド同期 段階③, spec 更新履歴 2026-12-02「段階③の決定」).
// Everything here works on the *storage form* of a page's user content: the
// same shaping saveDailyPage applies (trimmed highlight, caffeine rule,
// customFlags omitted when empty, normalized story entries), so a value that
// only differs by that shaping never counts as a change.

/**
 * A daily page's user content in storage form (no date/updatedAt/sync fields).
 * roughDay is carried (it keeps a page from counting as empty) but is not a
 * DAILY_CONTENT_KEYS field: the daily page never writes it, only the
 * 不調日モード screen does (saveRoughDay), so opening the page can't drop it.
 */
export type DailyContent = { highlight: string; storyEntries: StoryEntry[]; roughDay?: RoughDay } & HealthLogFields

export type DailyContentKey = 'highlight' | 'storyEntries' | HealthLogKey

/** The only fields compared and written. owner/realmId/$ts/updatedAt are not content. */
export const DAILY_CONTENT_KEYS: readonly DailyContentKey[] = ['highlight', 'storyEntries', ...HEALTH_LOG_KEYS]

// Story normalization fills a missing createdAt from "now"; a fixed value keeps
// comparisons of the same stored row stable between calls.
const COMPARE_NOW = '1970-01-01T00:00:00.000Z'

/** Storage form of anything shaped like a (possibly partial) daily page. */
export function toDailyContent(raw: unknown, nowIso: string = COMPARE_NOW): DailyContent {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const health = applyCaffeineRules(pickHealthLogFields(src as HealthLogFields))
  health.customFlags = customFlagsForStorage(health.customFlags)
  const out: DailyContent = {
    ...health,
    highlight: typeof src.highlight === 'string' ? src.highlight.trim() : '',
    storyEntries: normalizeStoryEntries(src.storyEntries, nowIso).entries,
  }
  const roughDay = normalizeRoughDay(src.roughDay)
  if (roughDay) out.roughDay = roughDay
  return out
}

/** Fields whose value differs (undefined in the result = clear that field). */
export function diffContent(base: DailyContent, next: DailyContent): Partial<DailyContent> {
  const out: Record<string, unknown> = {}
  for (const k of DAILY_CONTENT_KEYS) if (!sameValue(base[k], next[k])) out[k] = next[k]
  return out as Partial<DailyContent>
}

export function sameContent(a: DailyContent, b: DailyContent): boolean {
  return DAILY_CONTENT_KEYS.every((k) => sameValue(a[k], b[k]))
}

export function isContentEmpty(c: DailyContent): boolean {
  return c.highlight === '' && c.storyEntries.length === 0 && c.roughDay === undefined && isHealthLogEmpty(c)
}

/**
 * Three-way merge of story entries by id: apply what changed from `base` to
 * `next` (this screen's adds, edits, deletes) onto `current` (the DB's list,
 * which may hold entries another device added meanwhile). Kept in current's
 * order, with this screen's additions appended. An entry edited here but
 * deleted elsewhere is kept (the typed text is not thrown away).
 */
export function mergeStoryEntries(base: StoryEntry[], next: StoryEntry[], current: StoryEntry[]): StoryEntry[] {
  const baseById = new Map(base.map((e) => [e.id, e]))
  const nextById = new Map(next.map((e) => [e.id, e]))
  const out: StoryEntry[] = []
  for (const e of current) {
    if (baseById.has(e.id) && !nextById.has(e.id)) continue // deleted here
    const mine = nextById.get(e.id)
    const before = baseById.get(e.id)
    // Take this screen's version only when this screen changed (or added) it.
    out.push(mine !== undefined && (before === undefined || !sameValue(before, mine)) ? mine : e)
  }
  const present = new Set(out.map((e) => e.id))
  for (const e of next) {
    if (present.has(e.id)) continue
    const before = baseById.get(e.id)
    if (before === undefined || !sameValue(before, e)) out.push(e) // added, or edited here but gone there
  }
  return out
}

/**
 * The page's unsaved state, as the fields a save would send. Prefilled keys
 * (yesterday's bed/wake time carried over and not touched) don't count: the
 * page must not save just because it was opened.
 */
export function pendingDiff(
  base: DailyContent,
  state: DailyContent,
  prefilled: ReadonlySet<DailyContentKey>,
): Partial<DailyContent> {
  const diff = diffContent(base, state) as Record<string, unknown>
  for (const k of prefilled) delete diff[k]
  return diff as Partial<DailyContent>
}

export type RemoteAction = 'ignore' | 'reload' | 'defer'

/**
 * What the daily page does with a row the DB just reported: nothing when it is
 * our own save coming back (same content as the base), reload when the user
 * isn't editing, otherwise wait until editing ends.
 */
export function decideRemote(base: DailyContent, incoming: DailyContent, editing: boolean): RemoteAction {
  if (sameContent(base, incoming)) return 'ignore'
  return editing ? 'defer' : 'reload'
}
