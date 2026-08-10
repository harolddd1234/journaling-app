interface StorySectionProps {
  value: string
  onChange: (value: string) => void
}

export function StorySection({ value, onChange }: StorySectionProps) {
  return (
    <div className="space-y-1">
      <h2 className="text-sm font-medium text-neutral-500">ストーリー日記（任意、未入力でも保存できます）</h2>
      <textarea
        id="story-note"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        placeholder="今日をひとつの物語として書いてみる"
        className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
      />
    </div>
  )
}
