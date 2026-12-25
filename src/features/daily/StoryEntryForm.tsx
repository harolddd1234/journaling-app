import { useId, useRef, useState } from 'react'
import { ScoreInput } from '@/components/ScoreInput'
import { Disclosure } from '@/components/Collapsible'
import type { StoryRating } from '@/db/types'
import {
  formatRatingsShort,
  isDraftCommittable,
  STORY_RATING_FIELDS,
  STORY_TIME_SLOTS,
  type StoryDraft,
} from '@/lib/storyEntry'

interface StoryEntryFormProps {
  draft: StoryDraft
  onChange: (draft: StoryDraft) => void
  onSubmit: () => void
  onCancel: () => void
  /** Edit mode only. Placed away from save to avoid mis-taps (no confirm). */
  onDelete?: () => void
  /** Another card / add button was tapped, but this draft can't be saved (no event). */
  blocked?: boolean
  onDiscardAndSwitch?: () => void
  onKeepEditing?: () => void
}

const SELECTED = 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
const UNSELECTED = 'border-neutral-300 dark:border-neutral-700'
const FIELD =
  'w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900'

export function StoryEntryForm({
  draft,
  onChange,
  onSubmit,
  onCancel,
  onDelete,
  blocked = false,
  onDiscardAndSwitch,
  onKeepEditing,
}: StoryEntryFormProps) {
  const id = useId()
  // Collapsed by default so a day without ratings stays short; reopen state is
  // per form instance, not saved.
  const [ratingsOpen, setRatingsOpen] = useState(false)
  // After 「入力を続ける」: outline the event field until something is typed.
  const [eventAttention, setEventAttention] = useState(false)
  const eventRef = useRef<HTMLTextAreaElement>(null)
  const canSubmit = isDraftCommittable(draft)
  const answered = formatRatingsShort(draft.ratings)

  function keepEditing() {
    onKeepEditing?.()
    setEventAttention(true)
    eventRef.current?.focus()
  }

  function patch(partial: Partial<StoryDraft>) {
    onChange({ ...draft, ...partial })
  }

  function setRating(key: (typeof STORY_RATING_FIELDS)[number]['key'], v: number | undefined) {
    const ratings = { ...draft.ratings }
    if (v === undefined) delete ratings[key]
    else ratings[key] = v as StoryRating
    patch({ ratings })
  }

  return (
    <div className="space-y-3 rounded border border-neutral-300 p-3 dark:border-neutral-700">
      <div className="space-y-1">
        <h3 id={`${id}-slot`} className="text-sm font-medium text-neutral-500">
          時間帯
        </h3>
        <div role="radiogroup" aria-labelledby={`${id}-slot`} className="grid grid-cols-3 gap-1">
          {STORY_TIME_SLOTS.map((slot) => {
            const selected = draft.timeSlot === slot.value
            return (
              <button
                key={slot.value}
                type="button"
                role="radio"
                aria-checked={selected}
                // Required: tapping the selected slot again keeps it.
                onClick={() => patch({ timeSlot: slot.value })}
                className={`flex h-11 flex-col items-center justify-center rounded border text-sm leading-tight ${
                  selected ? SELECTED : UNSELECTED
                }`}
              >
                <span>{slot.label}</span>
                {slot.range !== '' && <span className="text-[10px] opacity-70">{slot.range}</span>}
              </button>
            )
          })}
        </div>
        {draft.timeSlot === 'other' && (
          <input
            type="text"
            aria-label="その他の内容（任意）"
            value={draft.otherLabel}
            onChange={(e) => patch({ otherLabel: e.target.value })}
            placeholder="例：ギタドラ、通院（任意）"
            className={FIELD}
          />
        )}
      </div>

      <div className="space-y-1">
        <label htmlFor={`${id}-event`} className="text-sm font-medium text-neutral-500">
          出来事
        </label>
        <textarea
          ref={eventRef}
          id={`${id}-event`}
          value={draft.event}
          onChange={(e) => patch({ event: e.target.value })}
          rows={3}
          placeholder="何があった？"
          className={`${FIELD} ${eventAttention && draft.event.trim() === '' ? 'ring-2 ring-violet-500' : ''}`}
        />
      </div>

      <div className="space-y-1">
        <label htmlFor={`${id}-insight`} className="text-sm font-medium text-neutral-500">
          気づき・原因の仮説（任意）
        </label>
        <textarea
          id={`${id}-insight`}
          value={draft.insight}
          onChange={(e) => patch({ insight: e.target.value })}
          rows={3}
          placeholder="なんでだと思う？（〜のせい？ でもOK）"
          className={FIELD}
        />
      </div>

      {/* Answers as plain gray text, not chips: black chips read as selected
          buttons (spec 2026-12-25). */}
      <Disclosure
        title="このときの状態（任意）"
        summary={answered === '' ? '未入力' : answered}
        open={ratingsOpen}
        onToggle={() => setRatingsOpen((o) => !o)}
      >
        {STORY_RATING_FIELDS.map((f, i) => {
          const v = draft.ratings[f.key]
          return (
            // Gap between the "higher = better" and "higher = worse" pairs.
            <div key={f.key} className={i === 2 ? 'pt-2' : undefined}>
              <ScoreInput
                label={f.label}
                value={v}
                onChange={(next) => setRating(f.key, next)}
                hint={f.direction === 'good' ? '高いほど良い' : '高いほど辛い'}
                valueLabel={v !== undefined ? f.labels[v] : undefined}
              />
            </div>
          )
        })}
      </Disclosure>

      {blocked && (
        <div
          role="alert"
          className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
        >
          <p>出来事が未入力のため保存できません</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onDiscardAndSwitch}
              className="min-h-11 rounded border border-amber-400 px-3 text-sm dark:border-amber-700"
            >
              {draft.mode === 'edit' ? '変更を取り消して移る' : '入力を消して移る'}
            </button>
            <button
              type="button"
              onClick={keepEditing}
              className="min-h-11 rounded bg-neutral-900 px-3 text-sm text-white dark:bg-white dark:text-neutral-900"
            >
              入力を続ける
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 pt-1">
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="rounded px-2 py-2 text-sm text-neutral-500 hover:text-neutral-700"
          >
            削除
          </button>
        )}
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-neutral-300 px-3 py-2 text-sm text-neutral-500 dark:border-neutral-700"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={!canSubmit}
            className="rounded bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
          >
            {draft.mode === 'new' ? '追加' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
