import { useId } from 'react'
import { clampSleepMinutes } from '@/lib/sleepDiary'

interface MinutesChoiceInputProps {
  label: string
  value: number | undefined
  options: readonly number[]
  onChange: (value: number | undefined) => void
}

// The widest option set (0/5/10/15/30/45/60/90/120). Every minutes item uses
// the same 9-column grid so the buttons line up between items and never wrap
// at an arbitrary point on a 375px screen (UI/UX review, 2026-12-16).
const GRID_COLUMNS = 9

// 睡眠日誌の「分」の項目 (2026-12-16): quick buttons plus a free number field.
// A button matching the value shows as selected; re-tapping it clears both.
// The field is text-base (16px): iOS zooms into smaller inputs on focus.
export function MinutesChoiceInput({ label, value, options, onChange }: MinutesChoiceInputProps) {
  const id = useId()
  return (
    <div className="space-y-1">
      <h4 id={`${id}-label`} className="text-sm font-medium text-neutral-500">
        {label}
      </h4>
      <div role="group" aria-labelledby={`${id}-label`} className="space-y-1">
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${GRID_COLUMNS}, minmax(0, 1fr))` }}>
          {options.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={value === n}
              onClick={() => onChange(value === n ? undefined : n)}
              className={`h-8 w-full rounded border text-sm ${
                value === n
                  ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                  : 'border-neutral-300 dark:border-neutral-700'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={600}
            aria-label={`${label}（分を入力）`}
            value={value ?? ''}
            onChange={(e) => {
              const raw = e.target.value
              if (raw === '') {
                onChange(undefined)
                return
              }
              const n = Number(raw)
              if (Number.isNaN(n)) return
              onChange(clampSleepMinutes(n))
            }}
            className="w-16 rounded border border-neutral-300 px-2 py-1 text-base dark:border-neutral-700 dark:bg-neutral-900"
          />
          <span className="text-sm text-neutral-500">分</span>
        </div>
      </div>
    </div>
  )
}
