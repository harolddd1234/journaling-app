import { memo } from 'react'

interface HighlightInputProps {
  value: string
  onChange: (value: string) => void
}

// memo: a save completing elsewhere (setSaveStatus('saved')) re-renders DailyPage;
// without this that would re-apply `value` to the controlled input and can
// force-commit an in-progress IME candidate on some setups.
export const HighlightInput = memo(function HighlightInput({ value, onChange }: HighlightInputProps) {
  return (
    <div className="space-y-1">
      <label htmlFor="highlight" className="text-sm font-medium text-neutral-500">
        今日のハイライト（必須）
      </label>
      <input
        id="highlight"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="今日いちばん印象に残ったこと"
        className="w-full rounded border border-neutral-300 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
      />
    </div>
  )
})
