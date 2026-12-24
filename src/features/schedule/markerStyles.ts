import type { ScheduleMarker } from '@/db/types'

type MarkerKey = ScheduleMarker | 'none'

// Pale fills with dark text (light) / dark fills with pale text (dark), both
// well above 4.5:1. Colours carry no meaning (spec): they're just a highlight.
const MARKER_FILL = {
  none: 'bg-neutral-100 text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100',
  blue: 'bg-blue-100 text-blue-950 dark:bg-blue-950 dark:text-blue-100',
  red: 'bg-red-100 text-red-950 dark:bg-red-950 dark:text-red-100',
  yellow: 'bg-yellow-100 text-yellow-950 dark:bg-yellow-950 dark:text-yellow-100',
} satisfies Record<MarkerKey, string>

/** Left-bar colour. */
const MARKER_BORDER = {
  none: 'border-neutral-400 dark:border-neutral-500',
  blue: 'border-blue-500 dark:border-blue-400',
  red: 'border-red-500 dark:border-red-400',
  yellow: 'border-yellow-500 dark:border-yellow-400',
} satisfies Record<MarkerKey, string>

// Centre pin (2026-12-24): a 2px frame drawn inside the block (outline with a
// negative offset, so the content box and memo line count don't change). In
// light mode the frame and the left bar go one shade darker, because the
// plain marker colours are only ~1.7-2.3:1 against the fill for yellow / none.
// Replaces MARKER_BORDER (never combined), so no two border colours compete.
const PIN_FRAME = {
  none: 'outline-2 -outline-offset-2 border-neutral-500 outline-neutral-500 dark:border-neutral-400 dark:outline-neutral-400',
  blue: 'outline-2 -outline-offset-2 border-blue-600 outline-blue-600 dark:border-blue-400 dark:outline-blue-400',
  red: 'outline-2 -outline-offset-2 border-red-600 outline-red-600 dark:border-red-400 dark:outline-red-400',
  yellow: 'outline-2 -outline-offset-2 border-yellow-700 outline-yellow-700 dark:border-yellow-400 dark:outline-yellow-400',
} satisfies Record<MarkerKey, string>

/** Fill + left bar (marker picker in the sheet). */
export const MARKER_CLASSES: Record<MarkerKey, string> = {
  none: `${MARKER_FILL.none} ${MARKER_BORDER.none}`,
  blue: `${MARKER_FILL.blue} ${MARKER_BORDER.blue}`,
  red: `${MARKER_FILL.red} ${MARKER_BORDER.red}`,
  yellow: `${MARKER_FILL.yellow} ${MARKER_BORDER.yellow}`,
}

/** Classes for a time-grid block: fill + either the plain bar or the pin frame. */
export function blockMarkerClasses(marker: ScheduleMarker | null, centerPin: boolean): string {
  const key = marker ?? 'none'
  return `${MARKER_FILL[key]} ${centerPin ? PIN_FRAME[key] : MARKER_BORDER[key]}`
}
