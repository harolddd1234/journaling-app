import { memo } from 'react'

interface GratitudeSectionProps {
  value: string[]
  onChange: (value: string[]) => void
}

// Kept as raw lines (including blanks) while editing so the textarea doesn't
// fight the user's cursor; blank-line filtering happens once at save time.
function toText(items: string[]): string {
  return items.join('\n')
}

function toItems(text: string): string[] {
  return text.split('\n')
}

// memo: keeps a save-status re-render of DailyPage from re-rendering this
// textarea (see HighlightInput for the IME rationale).
export const GratitudeSection = memo(function GratitudeSection({ value, onChange }: GratitudeSectionProps) {
  return (
    <div className="space-y-1">
      <h2 className="text-sm font-medium text-neutral-500">感謝日記（任意、未入力でも保存できます）</h2>
      <label htmlFor="gratitude-notes" className="text-sm text-neutral-500">
        今日感謝したいこと（1行1項目）
      </label>
      <textarea
        id="gratitude-notes"
        value={toText(value)}
        onChange={(e) => onChange(toItems(e.target.value))}
        rows={3}
        className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
      />
    </div>
  )
})
