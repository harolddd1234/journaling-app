import type { ScheduleMarker } from '@/db/types'

// Pale fills with dark text (light) / dark fills with pale text (dark), both
// well above 4.5:1. Colours carry no meaning (spec): they're just a highlight.
export const MARKER_CLASSES: Record<ScheduleMarker | 'none', string> = {
  none: 'bg-neutral-100 border-neutral-400 text-neutral-900 dark:bg-neutral-800 dark:border-neutral-500 dark:text-neutral-100',
  blue: 'bg-blue-100 border-blue-500 text-blue-950 dark:bg-blue-950 dark:border-blue-400 dark:text-blue-100',
  red: 'bg-red-100 border-red-500 text-red-950 dark:bg-red-950 dark:border-red-400 dark:text-red-100',
  yellow: 'bg-yellow-100 border-yellow-500 text-yellow-950 dark:bg-yellow-950 dark:border-yellow-400 dark:text-yellow-100',
}
