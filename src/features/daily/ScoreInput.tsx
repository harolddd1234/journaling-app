interface ScoreInputProps {
  label: string
  value: number | undefined
  // Yesterday's score, shown as a dashed-border hint on its button so the
  // user can see it as a candidate without it being pre-selected or saved.
  prevValue?: number
  onChange: (value: number | undefined) => void
  // Defaults to the 1-5 scale used by the original mood/condition scores.
  // Callers with a different range (e.g. meal count) can override it.
  options?: number[]
}

const DEFAULT_SCORES = Array.from({ length: 5 }, (_, i) => i + 1)

export function ScoreInput({ label, value, prevValue, onChange, options = DEFAULT_SCORES }: ScoreInputProps) {
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium text-neutral-500">{label}</h3>
      <div className="flex flex-wrap gap-1">
        {options.map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            onClick={() => onChange(value === score ? undefined : score)}
            className={`h-8 w-8 rounded border text-sm ${
              value === score
                ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                : value === undefined && prevValue === score
                  ? 'border-dashed border-neutral-400 text-neutral-500 dark:border-neutral-500'
                  : 'border-neutral-300 dark:border-neutral-700'
            }`}
          >
            {score}
          </button>
        ))}
      </div>
    </div>
  )
}
