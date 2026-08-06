interface MoodScoreInputProps {
  value: number | undefined
  onChange: (value: number | undefined) => void
}

const SCORES = Array.from({ length: 5 }, (_, i) => i + 1)

export function MoodScoreInput({ value, onChange }: MoodScoreInputProps) {
  return (
    <div className="space-y-1">
      <h2 className="text-sm font-medium text-neutral-500">気分（任意、1-5）</h2>
      <div className="flex flex-wrap gap-1">
        {SCORES.map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            onClick={() => onChange(value === score ? undefined : score)}
            className={`h-8 w-8 rounded border text-sm ${
              value === score
                ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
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
