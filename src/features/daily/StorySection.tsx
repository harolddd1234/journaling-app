import { memo } from 'react'

interface StorySectionProps {
  value: string[]
  onChange: (value: string[]) => void
}

// memo: keeps a save-status re-render of DailyPage from re-rendering these
// textareas (see HighlightInput for the IME rationale).
export const StorySection = memo(function StorySection({ value, onChange }: StorySectionProps) {
  // Always end with an editable spot to write into: if a save cycle strips
  // trailing blanks (see saveDailyPage), this keeps the "add a fresh box"
  // affordance from disappearing out from under the user.
  const entries = value.length === 0 ? [''] : value

  function updateEntry(index: number, text: string) {
    const next = [...entries]
    next[index] = text
    onChange(next)
  }

  function removeEntry(index: number) {
    onChange(entries.filter((_, i) => i !== index))
  }

  function addEntry() {
    onChange([...entries, ''])
  }

  return (
    <div className="space-y-2">
      <h2 className="text-sm font-medium text-neutral-500">ストーリー日記（任意、未入力でも保存できます）</h2>
      {entries.map((entry, index) => (
        <div key={index} className="flex gap-2">
          <textarea
            value={entry}
            onChange={(e) => updateEntry(index, e.target.value)}
            rows={4}
            placeholder="今日をひとつの物語として書いてみる"
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
          {entries.length > 1 && (
            <button
              type="button"
              onClick={() => removeEntry(index)}
              className="self-start text-xs text-neutral-400 hover:text-neutral-600"
            >
              削除
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={addEntry}
        className="rounded border border-neutral-300 px-3 py-1 text-sm text-neutral-500 dark:border-neutral-700"
      >
        ＋ 追記
      </button>
    </div>
  )
})
