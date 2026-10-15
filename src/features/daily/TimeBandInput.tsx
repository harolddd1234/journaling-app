import { useId } from 'react'
import type { CaffeineTimeBand } from '@/db/types'
import { CAFFEINE_TIME_BANDS } from '@/lib/healthLog'

interface TimeBandInputProps {
  label: string
  hint: string
  value: CaffeineTimeBand | undefined
  // Yesterday's band, shown as a dashed-border hint (same convention as ScoreInput).
  prevValue?: CaffeineTimeBand
  onChange: (value: CaffeineTimeBand | undefined) => void
}

// Kanji-only buttons (not emoji): 🌅/🌇 were hard to tell apart at button size
// and render differently per device (UI/UX review, 2026-10-15).
export function TimeBandInput({ label, hint, value, prevValue, onChange }: TimeBandInputProps) {
  const id = useId()
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id={`${id}-label`} className="text-sm font-medium text-neutral-500">
          {label}
        </h3>
        <span id={`${id}-hint`} className="text-[10px] text-neutral-400">
          {hint}
        </span>
      </div>
      <div role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`} className="flex flex-wrap gap-1">
        {CAFFEINE_TIME_BANDS.map((band) => (
          <button
            key={band.value}
            type="button"
            aria-label={band.ariaLabel}
            aria-pressed={value === band.value}
            onClick={() => onChange(value === band.value ? undefined : band.value)}
            className={`h-8 w-8 rounded border text-sm ${
              value === band.value
                ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                : value === undefined && prevValue === band.value
                  ? 'border-dashed border-neutral-400 text-neutral-500 dark:border-neutral-500'
                  : 'border-neutral-300 dark:border-neutral-700'
            }`}
          >
            {band.label}
          </button>
        ))}
      </div>
    </div>
  )
}
