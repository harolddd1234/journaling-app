import { useId, type ReactNode } from 'react'

interface ScoreInputProps {
  label: string
  value: number | undefined
  // Yesterday's score, shown as a dashed-border hint on its button so the
  // user can see it as a candidate without it being pre-selected or saved.
  prevValue?: number
  onChange: (value: number | undefined) => void
  // Defaults to the 1-5 scale used by the original mood/condition scores.
  // Callers with a different range (e.g. meal count) can override it.
  options?: readonly number[]
  // Optional per-option button text (e.g. "3+" for a top-out value). Must
  // line up with `options` by index; falls back to the option's own number
  // when missing or when `labels` is omitted entirely.
  labels?: readonly string[]
  // Short reference note shown faintly on the label's row (e.g. what "1 cup"
  // means). Kept on the same row so it doesn't add a line every day.
  hint?: string
  // Word for the selected value, shown right after the label (e.g. "低め").
  valueLabel?: string
  // Fixed grid columns (e.g. 5 for a 10-option scale that must not wrap
  // unevenly on a 375px screen). Omitted: buttons flow and wrap.
  columns?: number
  // false: re-tapping the selected value keeps it (a value is always set).
  allowClear?: boolean
  // Small control right after the label (e.g. the 睡眠の質 「i」 toggle). Kept
  // outside the heading so it doesn't become part of the button group's name.
  labelExtra?: ReactNode
}

const DEFAULT_SCORES = Array.from({ length: 5 }, (_, i) => i + 1)

export function ScoreInput({
  label,
  value,
  prevValue,
  onChange,
  options = DEFAULT_SCORES,
  labels,
  hint,
  valueLabel,
  columns,
  allowClear = true,
  labelExtra,
}: ScoreInputProps) {
  const id = useId()
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex items-center">
          <h3 id={`${id}-label`} className="text-sm font-medium text-neutral-500">
            {label}
            {valueLabel && (
              <span className="ml-2 font-normal text-neutral-900 dark:text-neutral-100">{valueLabel}</span>
            )}
          </h3>
          {labelExtra}
        </div>
        {hint && (
          <span id={`${id}-hint`} className="text-[10px] text-neutral-400">
            {hint}
          </span>
        )}
      </div>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={columns ? 'grid gap-1' : 'flex flex-wrap gap-1'}
        style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
      >
        {options.map((score, i) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            onClick={() => onChange(value === score ? (allowClear ? undefined : score) : score)}
            className={`h-8 ${columns ? 'w-full' : 'w-8'} rounded border text-sm ${
              value === score
                ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                : value === undefined && prevValue === score
                  ? 'border-dashed border-neutral-400 text-neutral-500 dark:border-neutral-500'
                  : 'border-neutral-300 dark:border-neutral-700'
            }`}
          >
            {labels?.[i] ?? score}
          </button>
        ))}
      </div>
    </div>
  )
}
