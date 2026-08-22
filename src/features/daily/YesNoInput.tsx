interface YesNoInputProps {
  label: string
  value: boolean | undefined
  // Yesterday's value, shown as a dashed-border hint on its button so the
  // user can see it as a candidate without it being pre-selected or saved
  // (same convention as ScoreInput's prevValue).
  prevValue?: boolean
  onChange: (value: boolean | undefined) => void
}

const OPTIONS: { label: string; value: boolean }[] = [
  { label: 'あり', value: true },
  { label: 'なし', value: false },
]

export function YesNoInput({ label, value, prevValue, onChange }: YesNoInputProps) {
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium text-neutral-500">{label}</h3>
      <div className="flex flex-wrap gap-1">
        {OPTIONS.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(value === option.value ? undefined : option.value)}
            className={`h-8 rounded border px-3 text-sm ${
              value === option.value
                ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                : value === undefined && prevValue === option.value
                  ? 'border-dashed border-neutral-400 text-neutral-500 dark:border-neutral-500'
                  : 'border-neutral-300 dark:border-neutral-700'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}
