import { CUSTOM_FLAG_COUNT } from './constants'
import type { CustomFlagLabel } from '@/db/types'

export function emptyCustomFlagLabel(): CustomFlagLabel {
  return { label: '', visible: false }
}

export function normalizeCustomFlagLabels(labels: CustomFlagLabel[] | undefined): CustomFlagLabel[] {
  return Array.from({ length: CUSTOM_FLAG_COUNT }, (_, i) => labels?.[i] ?? emptyCustomFlagLabel())
}

export function normalizeCustomFlags(flags: (boolean | undefined)[] | undefined): (boolean | undefined)[] {
  return Array.from({ length: CUSTOM_FLAG_COUNT }, (_, i) => flags?.[i])
}
