import { useId, useState } from 'react'
import { ScoreInput } from '@/components/ScoreInput'
import type { StoryRating } from '@/db/types'
import {
  isDraftCommittable,
  ratingParts,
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
}

const SELECTED = 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
const UNSELECTED = 'border-neutral-300 dark:border-neutral-700'
const FIELD =
  'w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900'

export function StoryEntryForm({ draft, onChange, onSubmit, onCancel, onDelete }: StoryEntryFormProps) {
  const id = useId()
  // Collapsed by default so a day without ratings stays short; reopen state is
  // per form instance, not saved.
  const [ratingsOpen, setRatingsOpen] = useState(false)
  const canSubmit = isDraftCommittable(draft)
  const answered = ratingParts(draft.ratings)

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
          id={`${id}-event`}
          value={draft.event}
          onChange={(e) => patch({ event: e.target.value })}
          rows={3}
          placeholder="何があった？"
          className={FIELD}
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

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-neutral-500">このときの状態（任意）</h3>
        <button
          type="button"
          aria-expanded={ratingsOpen}
          onClick={() => setRatingsOpen((o) => !o)}
          className="flex w-full items-center justify-between gap-2 rounded border border-neutral-300 px-2 py-2 text-left dark:border-neutral-700"
        >
          <span className="flex flex-wrap gap-1">
            {STORY_RATING_FIELDS.map((f) => {
              const part = answered.find((p) => p.key === f.key)
              return (
                <span
                  key={f.key}
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    part
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                      : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'
                  }`}
                >
                  {part ? `${part.text} ${part.word}` : `${f.shortLabel} ‐`}
                </span>
              )
            })}
          </span>
          <span aria-hidden="true" className="text-xs text-neutral-500">
            {ratingsOpen ? '▲' : '▼'}
          </span>
        </button>
        {ratingsOpen && (
          <div className="space-y-2">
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
          </div>
        )}
      </div>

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
