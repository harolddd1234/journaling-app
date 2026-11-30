import { memo } from 'react'
import type { StoryEntry } from '@/db/types'
import {
  applyDraft,
  draftFromEntry,
  newStoryId,
  ratingParts,
  STORY_MARK,
  storyHeading,
  type StoryDraft,
} from '@/lib/storyEntry'
import { StoryEntryForm } from './StoryEntryForm'

interface StorySectionProps {
  date: string
  value: StoryEntry[]
  onChange: (value: StoryEntry[]) => void
  /** The single open 「出来事を記録」 form (new or edit), owned by DailyPage. */
  draft: StoryDraft | null
  onDraftChange: (draft: StoryDraft) => void
  /** Close the form after add / save / cancel / delete (drops the local backup). */
  onDraftClose: () => void
  onStartNew: () => void
  restored: boolean
}

// memo: keeps a save-status re-render of DailyPage from re-rendering these
// textareas (see HighlightInput for the IME rationale).
export const StorySection = memo(function StorySection({
  date,
  value,
  onChange,
  draft,
  onDraftChange,
  onDraftClose,
  onStartNew,
  restored,
}: StorySectionProps) {
  const formOpen = draft !== null
  const newFormOpen = draft?.mode === 'new' && !value.some((e) => e.id === draft.id)

  function updatePlain(id: string, text: string) {
    onChange(value.map((e) => (e.id === id ? { ...e, text } : e)))
  }

  function remove(id: string) {
    onChange(value.filter((e) => e.id !== id))
  }

  function addPlain() {
    onChange([...value, { id: newStoryId(), text: '' }])
  }

  function startEdit(entry: StoryEntry) {
    if (formOpen) return
    const d = draftFromEntry(entry, date)
    if (d) onDraftChange(d)
  }

  function submit() {
    if (!draft) return
    onChange(applyDraft(value, draft, new Date()))
    onDraftClose()
  }

  function deleteEditing() {
    if (!draft) return
    remove(draft.id)
    onDraftClose()
  }

  const notice = restored && (
    <p className="text-xs text-neutral-500" role="status">
      書きかけを復元しました
    </p>
  )

  return (
    <div className="space-y-2">
      <h2 className="text-sm font-medium text-neutral-500">ストーリー日記（任意、未入力でも保存できます）</h2>
      {value.map((entry) => {
        if (draft && draft.id === entry.id) {
          return (
            <div key={entry.id} className="space-y-1">
              {notice}
              <StoryEntryForm
                draft={draft}
                onChange={onDraftChange}
                onSubmit={submit}
                onCancel={onDraftClose}
                onDelete={deleteEditing}
              />
            </div>
          )
        }
        if (entry.structured) {
          return <StoryCard key={entry.id} entry={entry} disabled={formOpen} onEdit={() => startEdit(entry)} />
        }
        return (
          <div key={entry.id} className="flex gap-1">
            <textarea
              value={entry.text}
              onChange={(e) => updatePlain(entry.id, e.target.value)}
              rows={4}
              placeholder="今日をひとつの物語として書いてみる"
              className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
            />
            <button
              type="button"
              onClick={() => remove(entry.id)}
              className="min-h-11 min-w-11 self-start rounded px-2 text-xs text-neutral-400 hover:text-neutral-600"
            >
              削除
            </button>
          </div>
        )
      })}
      {newFormOpen && draft && (
        <div className="space-y-1">
          {notice}
          <StoryEntryForm draft={draft} onChange={onDraftChange} onSubmit={submit} onCancel={onDraftClose} />
        </div>
      )}
      {!formOpen && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onStartNew}
            className="rounded-full bg-neutral-900 px-4 py-2 text-sm text-white dark:bg-white dark:text-neutral-900"
          >
            ＋ 出来事を記録
          </button>
          <button
            type="button"
            onClick={addPlain}
            className="rounded border border-neutral-300 px-3 py-1 text-sm text-neutral-500 dark:border-neutral-700"
          >
            ＋ 追記
          </button>
        </div>
      )}
    </div>
  )
})

interface StoryCardProps {
  entry: StoryEntry
  disabled: boolean
  onEdit: () => void
}

function StoryCard({ entry, disabled, onEdit }: StoryCardProps) {
  const s = entry.structured!
  const parts = ratingParts(s.ratings)
  return (
    <div className="rounded bg-neutral-100 px-3 py-2 text-sm dark:bg-neutral-800">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">
          {STORY_MARK}
          {storyHeading(s)}
        </p>
        <button
          type="button"
          onClick={onEdit}
          disabled={disabled}
          className="-my-1 rounded px-2 py-1 text-xs text-neutral-500 hover:text-neutral-700 disabled:opacity-40"
        >
          編集
        </button>
      </div>
      {/* The whole body is also an edit target (one tap fewer than the button). */}
      <button
        type="button"
        onClick={onEdit}
        disabled={disabled}
        className="mt-1 block w-full space-y-1 text-left disabled:cursor-default"
      >
        {parts.length > 0 && (
          <span className="flex flex-wrap gap-1">
            {parts.map((p) => (
              <span
                key={p.key}
                className="rounded-full bg-white px-2 py-0.5 text-xs text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
              >
                {p.text} {p.word}
              </span>
            ))}
          </span>
        )}
        <span className="block text-xs text-neutral-500">【出来事】</span>
        <span className="block whitespace-pre-wrap break-words">{s.event}</span>
        {s.insight && (
          <>
            <span className="block text-xs text-neutral-500">【気づき】</span>
            <span className="block whitespace-pre-wrap break-words">{s.insight}</span>
          </>
        )}
      </button>
    </div>
  )
}
