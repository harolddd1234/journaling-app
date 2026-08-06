import type { Kpt } from '@/db/types'

interface KptSectionProps {
  value: Kpt
  onChange: (value: Kpt) => void
}

const FIELDS: { key: keyof Kpt; label: string }[] = [
  { key: 'keep', label: 'Keep（続けたいこと）' },
  { key: 'problem', label: 'Problem（うまくいかなかったこと）' },
  { key: 'try', label: 'Try（次に試すこと）' },
]

// Kept as raw lines (including blanks) while editing so the textarea doesn't
// fight the user's cursor; blank-line filtering happens once at save time.
function toText(items: string[]): string {
  return items.join('\n')
}

function toItems(text: string): string[] {
  return text.split('\n')
}

export function KptSection({ value, onChange }: KptSectionProps) {
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-medium text-neutral-500">KPT（任意、未入力でも保存できます）</h2>
      {FIELDS.map(({ key, label }) => (
        <div key={key} className="space-y-1">
          <label htmlFor={`kpt-${key}`} className="text-sm text-neutral-500">
            {label}
          </label>
          <textarea
            id={`kpt-${key}`}
            value={toText(value[key])}
            onChange={(e) => onChange({ ...value, [key]: toItems(e.target.value) })}
            rows={2}
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
        </div>
      ))}
    </div>
  )
}
