import { useState } from 'react'
import type { ActualItem, ScheduleItem, ScheduleMarker } from '@/db/types'
import { BottomSheet } from '@/components/BottomSheet'
import { DAY_MINUTES, endFor, endOptions, formatMin, formatRange, SLOT_MINUTES, startOptions } from '@/lib/schedule'
import { MARKER_CLASSES } from './markerStyles'

export type SheetTarget =
  | { kind: 'new'; item: ActualItem }
  | { kind: 'edit'; item: ActualItem }
  | { kind: 'view'; item: ScheduleItem }

interface ScheduleItemSheetProps {
  target: SheetTarget | null
  /** Ideal items offered as title candidates (actual items only). */
  candidates?: ScheduleItem[]
  onSave: (item: ActualItem) => void
  onDelete: (id: string) => void
  onClose: () => void
}

const MARKER_OPTIONS: { value: ScheduleMarker | null; label: string }[] = [
  { value: null, label: 'なし' },
  { value: 'blue', label: '青' },
  { value: 'red', label: '赤' },
  { value: 'yellow', label: '黄' },
]

export function ScheduleItemSheet({ target, candidates, onSave, onDelete, onClose }: ScheduleItemSheetProps) {
  return (
    <BottomSheet open={target !== null} onClose={onClose} ariaLabel="予定">
      {target?.kind === 'view' ? (
        <ViewBody item={target.item} onClose={onClose} />
      ) : target ? (
        // key: reset the form when switching between items
        <EditBody
          key={target.item.id}
          isNew={target.kind === 'new'}
          initial={target.item}
          candidates={candidates ?? []}
          onSave={onSave}
          onDelete={onDelete}
          onClose={onClose}
        />
      ) : null}
    </BottomSheet>
  )
}

function ViewBody({ item, onClose }: { item: ScheduleItem; onClose: () => void }) {
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs text-neutral-500">理想の予定</span>
        <button type="button" onClick={onClose} className="-m-2 p-2 text-sm underline">
          閉じる
        </button>
      </div>
      <p className="text-base font-medium">
        {item.title} {item.centerPin && '📌'}
      </p>
      <p className="text-sm text-neutral-500">{formatRange(item.startMin, item.endMin)}</p>
      {item.memo && <p className="whitespace-pre-wrap break-words text-sm">{item.memo}</p>}
      <p className="text-xs text-neutral-400">理想の変更は「パターン」から行います。</p>
    </div>
  )
}

interface EditBodyProps {
  isNew: boolean
  initial: ActualItem
  candidates: ScheduleItem[]
  onSave: (item: ActualItem) => void
  onDelete: (id: string) => void
  onClose: () => void
}

function EditBody({ isNew, initial, candidates, onSave, onDelete, onClose }: EditBodyProps) {
  const [title, setTitle] = useState(initial.title)
  const [startMin, setStartMin] = useState(initial.startMin)
  const [endMin, setEndMin] = useState(initial.endMin)
  const [marker, setMarker] = useState<ScheduleMarker | null>(initial.marker)
  const [centerPin, setCenterPin] = useState(initial.centerPin)
  const [memo, setMemo] = useState(initial.memo ?? '')
  const [idealItemId, setIdealItemId] = useState<string | null>(initial.idealItemId)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const canSave = title.trim() !== ''

  function pickCandidate(c: ScheduleItem) {
    setTitle(c.title)
    setIdealItemId(c.id)
    setMarker(c.marker)
    setCenterPin(c.centerPin)
    setEndMin(endFor(startMin, c.endMin - c.startMin))
  }

  function changeTitle(v: string) {
    setTitle(v)
    // Typing over a picked candidate turns it into a free-text item.
    if (idealItemId !== null) setIdealItemId(null)
  }

  function changeStart(v: number) {
    // Keep the duration; the end can never pass next 5:00.
    const duration = endMin - startMin
    setStartMin(v)
    setEndMin(Math.max(v + SLOT_MINUTES, Math.min(DAY_MINUTES, v + duration)))
  }

  function save() {
    if (!canSave) return
    onSave({
      id: initial.id,
      title: title.trim(),
      startMin,
      endMin,
      memo: memo.trim() === '' ? null : memo,
      marker,
      centerPin,
      idealItemId,
    })
  }

  return (
    <div>
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
        <button type="button" onClick={onClose} className="-m-2 p-2 text-sm">
          キャンセル
        </button>
        <span className="text-sm font-medium">{isNew ? '新しい予定' : '予定を編集'}</span>
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          className="-m-2 p-2 text-sm font-medium disabled:opacity-30"
        >
          {isNew ? '追加' : '保存'}
        </button>
      </div>

      <div className="space-y-4 p-4">
        {candidates.length > 0 && (
          <div className="space-y-1">
            <span className="text-xs text-neutral-500">理想から選ぶ</span>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => pickCandidate(c)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
                    idealItemId === c.id
                      ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                      : 'border-neutral-300 dark:border-neutral-700'
                  }`}
                >
                  {c.title}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="block space-y-1">
          <span className="text-xs text-neutral-500">タイトル（必須）</span>
          <input
            value={title}
            onChange={(e) => changeTitle(e.target.value)}
            placeholder="例: 勉強"
            className="w-full rounded border border-neutral-300 bg-transparent px-2 py-2 text-base dark:border-neutral-700"
          />
        </label>

        <div className="flex items-center gap-2">
          <label className="flex-1 space-y-1">
            <span className="text-xs text-neutral-500">開始</span>
            <select
              value={startMin}
              onChange={(e) => changeStart(Number(e.target.value))}
              className="w-full rounded border border-neutral-300 bg-transparent px-2 py-2 text-base dark:border-neutral-700"
            >
              {startOptions().map((m) => (
                <option key={m} value={m}>
                  {formatMin(m)}
                </option>
              ))}
            </select>
          </label>
          <span className="pt-5 text-neutral-400">–</span>
          <label className="flex-1 space-y-1">
            <span className="text-xs text-neutral-500">終了</span>
            <select
              value={endMin}
              onChange={(e) => setEndMin(Number(e.target.value))}
              className="w-full rounded border border-neutral-300 bg-transparent px-2 py-2 text-base dark:border-neutral-700"
            >
              {endOptions(startMin).map((m) => (
                <option key={m} value={m}>
                  {formatMin(m)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="space-y-1">
          <span className="text-xs text-neutral-500">マーカー</span>
          <div className="flex gap-2">
            {MARKER_OPTIONS.map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => setMarker(o.value)}
                aria-pressed={marker === o.value}
                className={`h-11 flex-1 rounded border-l-4 text-sm ${MARKER_CLASSES[o.value ?? 'none']} ${
                  marker === o.value ? 'ring-2 ring-neutral-900 dark:ring-white' : ''
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-sm">センターピン 📌</span>
            <span className="block text-xs text-neutral-500">生活リズムの軸にしたい予定の目印です</span>
          </span>
          <input
            type="checkbox"
            checked={centerPin}
            onChange={(e) => setCenterPin(e.target.checked)}
            className="h-6 w-6 shrink-0"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs text-neutral-500">メモ（任意）</span>
          <textarea
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            rows={2}
            className="w-full rounded border border-neutral-300 bg-transparent px-2 py-2 text-base dark:border-neutral-700"
          />
        </label>

        {!isNew &&
          (confirmDelete ? (
            <div className="flex items-center justify-between gap-2 rounded border border-red-300 p-3 dark:border-red-800">
              <span className="text-sm">この予定を削除しますか？</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmDelete(false)} className="px-3 py-2 text-sm">
                  やめる
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(initial.id)}
                  className="rounded bg-red-600 px-3 py-2 text-sm text-white"
                >
                  削除する
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="w-full py-3 text-center text-sm text-red-600 dark:text-red-400"
            >
              予定を削除
            </button>
          ))}
      </div>
    </div>
  )
}
