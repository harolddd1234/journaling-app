import type { RoughBedBand, RoughDay, RoughTag, RoughWakeBand, SignTag } from '@/db/types'
import { toDateStr, toLocalIso } from './date'

// 不調日モード (spec 更新履歴 2026-12-29). The single place that knows the
// fixed value sets, their labels and order, and how a stored roughDay is
// checked (daily page reads, import, demo all go through normalizeRoughDay).

export interface Choice<T extends string> {
  value: T
  label: string
}

export const ROUGH_BED_BANDS = [
  { value: '-23', label: '〜23時' },
  { value: '0', label: '0時ごろ' },
  { value: '1', label: '1時ごろ' },
  { value: '2+', label: '2時以降' },
  { value: 'unknown', label: 'わからない' },
] as const satisfies readonly Choice<RoughBedBand>[]

export const ROUGH_WAKE_BANDS = [
  { value: '-7', label: '〜7時' },
  { value: '8', label: '8時ごろ' },
  { value: '9-10', label: '9〜10時' },
  { value: '11+', label: '11時以降' },
  { value: 'unknown', label: 'わからない' },
] as const satisfies readonly Choice<RoughWakeBand>[]

export const ROUGH_TAGS = [
  { value: 'headache', label: '頭痛' },
  { value: 'sleepiness', label: '眠気' },
  { value: 'fatigue', label: 'だるさ' },
  { value: 'low_mood', label: '気分の落ち込み' },
  { value: 'anxiety', label: '不安' },
  { value: 'drank_too_much', label: '飲みすぎ' },
  { value: 'poor_sleep', label: '眠れなかった' },
] as const satisfies readonly Choice<RoughTag>[]

// 振り返りの「サイン」: the 7 above plus three only asked afterwards.
export const SIGN_TAGS = [
  ...ROUGH_TAGS,
  { value: 'overslept', label: '寝坊' },
  { value: 'want_cancel', label: '予定を減らしたくなった' },
  { value: 'avoid_people', label: '人と話したくない' },
] as const satisfies readonly Choice<SignTag>[]

// Fail to compile when a type gains a value missing from its list.
type Missing<T, L extends readonly { value: string }[]> = Exclude<T, L[number]['value']>
export const ROUGH_LISTS_EXHAUSTIVE: [
  Missing<RoughBedBand, typeof ROUGH_BED_BANDS> | Missing<RoughWakeBand, typeof ROUGH_WAKE_BANDS> | Missing<SignTag, typeof SIGN_TAGS>,
] extends [never]
  ? true
  : never = true

const BED_VALUES: readonly string[] = ROUGH_BED_BANDS.map((b) => b.value)
const WAKE_VALUES: readonly string[] = ROUGH_WAKE_BANDS.map((b) => b.value)
const ROUGH_TAG_VALUES: readonly string[] = ROUGH_TAGS.map((t) => t.value)
const SIGN_TAG_VALUES: readonly string[] = SIGN_TAGS.map((t) => t.value)

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Known values only, no duplicates, in the list's order (so order never reads as a change). */
export function normalizeTags<T extends string>(raw: unknown, allowed: readonly string[]): T[] {
  if (!Array.isArray(raw)) return []
  const set = new Set(raw.filter((v): v is string => typeof v === 'string'))
  return allowed.filter((v) => set.has(v)) as T[]
}

export function normalizeRoughTags(raw: unknown): RoughTag[] {
  return normalizeTags<RoughTag>(raw, ROUGH_TAG_VALUES)
}

export function normalizeSignTags(raw: unknown): SignTag[] {
  return normalizeTags<SignTag>(raw, SIGN_TAG_VALUES)
}

export interface RoughDayCheck {
  value: RoughDay | undefined
  /** Something was there but not an object (dropped) or a sub-field was invalid (nulled). */
  repaired: boolean
}

/**
 * Storage form of a stored/imported roughDay. Absent (undefined/null) stays
 * absent; a non-object is dropped; invalid sub-fields become null and unknown
 * tags are dropped. An object, even with every answer null, stays a 不調日モード day.
 */
export function checkRoughDay(raw: unknown): RoughDayCheck {
  if (raw === undefined || raw === null) return { value: undefined, repaired: false }
  if (!isObject(raw)) return { value: undefined, repaired: true }
  let repaired = false
  const pick = <T>(v: unknown, ok: (v: unknown) => v is T): T | null => {
    if (v === undefined || v === null) return null
    if (ok(v)) return v
    repaired = true
    return null
  }
  const tags = normalizeRoughTags(raw.tags)
  // A shorter list means an unknown or duplicate value was dropped (a mere
  // reordering keeps the length and is not a repair).
  if (raw.tags !== undefined && raw.tags !== null && (!Array.isArray(raw.tags) || raw.tags.length !== tags.length)) {
    repaired = true
  }
  const enteredAt = typeof raw.enteredAt === 'string' && raw.enteredAt !== '' ? raw.enteredAt : ''
  if (enteredAt === '') repaired = true
  return {
    value: {
      enteredAt,
      enteredLate: raw.enteredLate === true,
      bedBand: pick(raw.bedBand, (v): v is RoughBedBand => typeof v === 'string' && BED_VALUES.includes(v)),
      wakeBand: pick(raw.wakeBand, (v): v is RoughWakeBand => typeof v === 'string' && WAKE_VALUES.includes(v)),
      tags,
      cancelledPlans: pick(raw.cancelledPlans, (v): v is true => v === true),
    },
    repaired,
  }
}

export function normalizeRoughDay(raw: unknown): RoughDay | undefined {
  return checkRoughDay(raw).value
}

/** The roughDay a first save in 不調日モード creates. */
export function newRoughDay(date: string, now: Date): RoughDay {
  return {
    enteredAt: toLocalIso(now),
    enteredLate: toDateStr(now) > date,
    bedBand: null,
    wakeBand: null,
    tags: [],
    cancelledPlans: null,
  }
}

/**
 * One tap on the 不調日モード screen: a band/plan answer (null clears it) or
 * one tag switched on/off. Applied to the DB's current value inside the save
 * transaction, so another device's answer to a different question survives.
 */
export type RoughDayPatch = Partial<Pick<RoughDay, 'bedBand' | 'wakeBand' | 'cancelledPlans'>> & {
  tagOn?: RoughTag
  tagOff?: RoughTag
}

/** enteredAt/enteredLate always stay as the DB has them (`current`), else `created`. */
export function applyRoughPatch(current: RoughDay | undefined, created: RoughDay, patch: RoughDayPatch): RoughDay {
  const out: RoughDay = { ...(current ?? created), tags: [...(current ?? created).tags] }
  if ('bedBand' in patch) out.bedBand = patch.bedBand ?? null
  if ('wakeBand' in patch) out.wakeBand = patch.wakeBand ?? null
  if ('cancelledPlans' in patch) out.cancelledPlans = patch.cancelledPlans ?? null
  let tags: string[] = out.tags
  if (patch.tagOn) tags = [...tags, patch.tagOn]
  if (patch.tagOff) tags = tags.filter((t) => t !== patch.tagOff)
  out.tags = normalizeRoughTags(tags)
  return out
}

const tagLabel = new Map<string, string>(SIGN_TAGS.map((t) => [t.value, t.label]))

export function signTagLabel(tag: SignTag): string {
  return tagLabel.get(tag) ?? tag
}

/** `体調2・頭痛・だるさ・休んだ` (spec: 体調・tags in table order・休んだ only when chosen). */
export function roughDaySummary(rough: RoughDay, morningCondition: number | undefined): string {
  const parts: string[] = []
  if (morningCondition !== undefined) parts.push(`体調${morningCondition}`)
  for (const t of rough.tags) parts.push(signTagLabel(t))
  if (rough.cancelledPlans === true) parts.push('休んだ')
  return parts.join('・')
}
