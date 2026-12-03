import { CUSTOM_FLAG_COUNT } from './constants'
import type { CustomFlagLabel } from '@/db/types'

export function emptyCustomFlagLabel(): CustomFlagLabel {
  return { label: '', visible: false }
}

export function normalizeCustomFlagLabels(labels: CustomFlagLabel[] | undefined): CustomFlagLabel[] {
  return Array.from({ length: CUSTOM_FLAG_COUNT }, (_, i) => labels?.[i] ?? emptyCustomFlagLabel())
}

// The single entry point for reading a stored/imported customFlags value into
// the fixed-length (boolean | null)[] shape. Empty slots are null since v11
// (2026-12-03), but every older shape still has to read correctly:
// undefined holes (pre-v11, or pre-v11 code still writing to a v11 DB), and a
// plain object keyed "0".."4" (how Dexie Cloud delivers an array that had
// undefined holes). Anything that isn't a boolean reads as empty.
export function normalizeCustomFlags(raw: unknown): (boolean | null)[] {
  const src = typeof raw === 'object' && raw !== null ? (raw as Record<number, unknown>) : {}
  return Array.from({ length: CUSTOM_FLAG_COUNT }, (_, i) => {
    const v = src[i]
    return typeof v === 'boolean' ? v : null
  })
}

// Storage form: the normalized array, or undefined (field omitted) when no
// slot holds a value, so a day with no flags stores nothing.
export function customFlagsForStorage(raw: unknown): (boolean | null)[] | undefined {
  const flags = normalizeCustomFlags(raw)
  return flags.some((f) => f !== null) ? flags : undefined
}
