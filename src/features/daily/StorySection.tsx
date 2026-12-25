import { memo, useLayoutEffect, useRef } from 'react'
import type { StoryEntry } from '@/db/types'
import { applyDraft, ratingParts, STORY_MARK, storyHeading, type StoryDraft } from '@/lib/storyEntry'
import { StoryEntryForm } from './StoryEntryForm'

/** What the user tapped while a form may be open (spec 更新履歴 2026-12-25). */
export type StorySwitchTarget = { kind: 'new' } | { kind: 'edit'; entryId: string } | { kind: 'plain' }

interface StorySectionProps {
  value: StoryEntry[]
  onChange: (value: StoryEntry[]) => void
  /** The single open 「出来事を記録」 form (new or edit), owned by DailyPage. */
  draft: StoryDraft | null
  onDraftChange: (draft: StoryDraft) => void
  /** Close the form after add / save / cancel / delete (drops the local backup). */
  onDraftClose: () => void
  /** Puts away the open form (DailyPage decides how), then opens the target. */
  onSwitch: (target: StorySwitchTarget) => void
  /** The open form can't be saved and the user is asked (see StoryEntryForm). */
  switchBlocked: boolean
  onDiscardAndSwitch: () => void
  onKeepEditing: () => void
  /** Bumped when the form (or its question) should be scrolled into view. */
  scrollKey: number
  /** Entry just saved by a switch: shows 「保存しました」 on its card. */
  savedEntryId: string | null
  restored: boolean
}

// memo: keeps a save-status re-render of DailyPage from re-rendering these
// textareas (see HighlightInput for the IME rationale).
export const StorySection = memo(function StorySection({
  value,
  onChange,
  draft,
  onDraftChange,
  onDraftClose,
  onSwitch,
  switchBlocked,
  onDiscardAndSwitch,
  onKeepEditing,
  scrollKey,
  savedEntryId,
  restored,
}: StorySectionProps) {
  const formOpen = draft !== null
  const newFormOpen = draft?.mode === 'new' && !value.some((e) => e.id === draft.id)
  const formRef = useRef<HTMLDivElement>(null)

  // After a switch the old form turned back into a card and the page moved:
  // bring the new form (or the question on the old one) into view.
  useLayoutEffect(() => {
    if (scrollKey === 0) return
    const form = formRef.current
    if (!form) return
    const target = form.querySelector<HTMLElement>('[role="alert"]') ?? form
    target.scrollIntoView({ block: 'nearest' })
  }, [scrollKey])

  function updatePlain(id: string, text: string) {
    onChange(value.map((e) => (e.id === id ? { ...e, text } : e)))
  }

  function remove(id: string) {
    onChange(value.filter((e) => e.id !== id))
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

  function form(onDelete?: () => void) {
    if (!draft) return null
    return (
      <div ref={formRef} className="space-y-1">
        {notice}
        <StoryEntryForm
          draft={draft}
          onChange={onDraftChange}
          onSubmit={submit}
          onCancel={onDraftClose}
          onDelete={onDelete}
          blocked={switchBlocked}
          onDiscardAndSwitch={onDiscardAndSwitch}
          onKeepEditing={onKeepEditing}
        />
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-neutral-500">未入力でも保存できます</p>
      {value.map((entry) => {
        if (draft && draft.id === entry.id) {
          return <div key={entry.id}>{form(deleteEditing)}</div>
        }
        if (entry.structured) {
          return (
            <StoryCard
              key={entry.id}
              entry={entry}
              justSaved={savedEntryId === entry.id}
              onEdit={() => onSwitch({ kind: 'edit', entryId: entry.id })}
            />
          )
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
      {newFormOpen && form()}
      {/* Shown with a form open too (no lock), set apart from the form's own
          buttons; 「＋ 出来事を記録」 drops to an outline so the form's [追加]
          stays the one primary button. */}
      <div className={`flex flex-wrap gap-2 ${formOpen ? 'mt-6 border-t border-neutral-300 pt-6 dark:border-neutral-700' : ''}`}>
        <button
          type="button"
          onClick={() => onSwitch({ kind: 'new' })}
          className={`rounded-full px-4 py-2 text-sm ${
            formOpen
              ? 'border border-neutral-400 text-neutral-700 dark:border-neutral-500 dark:text-neutral-200'
              : 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
          }`}
        >
          ＋ 出来事を記録
        </button>
        <button
          type="button"
          onClick={() => onSwitch({ kind: 'plain' })}
          className="rounded border border-neutral-300 px-3 py-1 text-sm text-neutral-500 dark:border-neutral-700"
        >
          ＋ 追記
        </button>
      </div>
    </div>
  )
})

interface StoryCardProps {
  entry: StoryEntry
  justSaved: boolean
  onEdit: () => void
}

function StoryCard({ entry, justSaved, onEdit }: StoryCardProps) {
  const s = entry.structured!
  const parts = ratingParts(s.ratings)
  return (
    <div className="rounded bg-neutral-100 px-3 py-2 text-sm dark:bg-neutral-800">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">
          {STORY_MARK}
          {storyHeading(s)}
          {justSaved && (
            <span role="status" className="ml-2 text-xs font-normal text-violet-700 dark:text-violet-300">
              保存しました
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={onEdit}
          className="-my-1 rounded px-2 py-1 text-xs text-neutral-500 hover:text-neutral-700"
        >
          編集
        </button>
      </div>
      {/* The whole body is also an edit target (one tap fewer than the button).
          It reacts to the press: with no lock, a stray tap while scrolling
          switches forms, so it should be visible. */}
      <button
        type="button"
        onClick={onEdit}
        className="mt-1 block w-full space-y-1 rounded text-left active:bg-neutral-200 dark:active:bg-neutral-700"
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
