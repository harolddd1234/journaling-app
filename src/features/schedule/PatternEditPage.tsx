import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { commitPatternChanges } from '@/db/schedule'
import { patternEditBlockReason, useCloudStatus } from '@/db/cloudStatus'
import { db } from '@/db/schema'
import type { ActualItem, ScheduleItem } from '@/db/types'
import { endFor, scheduleToday, WEEKDAY_LABELS } from '@/lib/schedule'
import { TimeGrid } from './TimeGrid'
import { ScheduleItemSheet, type SheetTarget } from './ScheduleItemSheet'

interface PatternEditPageProps {
  patternId: string
  onBack: () => void
}

function toSheetItem(item: ScheduleItem): ActualItem {
  return { ...item, idealItemId: null }
}

function fromSheetItem({ idealItemId: _ignored, ...item }: ActualItem): ScheduleItem {
  return item
}

// One pattern's ideal timeline. Read-only until "編集"; edits live in a
// draft and are written (after freezing past days) only on "完了".
export function PatternEditPage({ patternId, onBack }: PatternEditPageProps) {
  const pattern = useLiveQuery(async () => (await db.schedulePatterns.get(patternId)) ?? null, [patternId])
  const [draft, setDraft] = useState<ScheduleItem[] | null>(null)
  const [dirty, setDirty] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [sheet, setSheet] = useState<SheetTarget | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Logged in, editing waits until this device is in sync (段階④).
  const editBlocked = patternEditBlockReason(useCloudStatus())

  if (pattern === undefined) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }
  if (pattern === null) {
    return (
      <div className="space-y-4 p-4">
        <button type="button" onClick={onBack} className="-m-2 p-2 text-sm underline">
          戻る
        </button>
        <p className="text-sm text-neutral-500">このパターンは見つかりませんでした（削除された可能性があります）。</p>
      </div>
    )
  }

  const editing = draft !== null
  const items = draft ?? pattern.items

  function setItems(next: ScheduleItem[]) {
    setDraft(next)
    setDirty(true)
  }

  function upsert(item: ScheduleItem) {
    const cur = draft ?? []
    setItems(cur.some((i) => i.id === item.id) ? cur.map((i) => (i.id === item.id ? item : i)) : [...cur, item])
  }

  function cancelEdit() {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true)
      return
    }
    setDraft(null)
    setDirty(false)
    setConfirmDiscard(false)
  }

  async function commit() {
    if (!draft) return
    setSaving(true)
    setError(null)
    try {
      await commitPatternChanges(scheduleToday(), (current) =>
        current.map((p) => (p.id === patternId ? { ...p, items: draft } : p)),
      )
      setDraft(null)
      setDirty(false)
      setConfirmDiscard(false)
    } catch {
      setError('保存に失敗しました')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`min-h-svh pb-8 ${editing ? 'bg-amber-50 dark:bg-amber-950/30' : ''}`}>
      <div className="sticky top-0 z-40 space-y-1 border-b border-neutral-200 bg-white px-4 pb-2 pt-3 dark:border-neutral-800 dark:bg-neutral-950">
        {editing ? (
          <div className="-mx-4 -mt-3 flex items-center justify-between bg-amber-100 px-4 py-3 dark:bg-amber-900">
            <button type="button" onClick={cancelEdit} className="-m-2 p-2 text-sm">
              キャンセル
            </button>
            <span className="text-sm font-medium">編集中</span>
            <button
              type="button"
              onClick={() => void commit()}
              disabled={saving}
              className="-m-2 p-2 text-sm font-medium disabled:opacity-30"
            >
              完了
            </button>
          </div>
        ) : (
          <header className="flex items-center justify-between">
            <button type="button" onClick={onBack} className="-m-2 p-2 text-sm underline">
              戻る
            </button>
            <h1 className="min-w-0 truncate px-2 text-base font-medium">{pattern.name}</h1>
            <button
              type="button"
              onClick={() => {
                setDraft(pattern.items)
                setDirty(false)
              }}
              disabled={editBlocked !== null}
              className="-m-2 p-2 text-sm underline disabled:opacity-30"
            >
              編集
            </button>
          </header>
        )}
        {!editing && editBlocked !== null && <p className="text-xs text-neutral-500">{editBlocked}</p>}
        {confirmDiscard && (
          <div className="flex items-center justify-between gap-2 py-1 text-sm">
            <span>変更を破棄しますか？</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirmDiscard(false)} className="px-2 py-2">
                編集を続ける
              </button>
              <button type="button" onClick={cancelEdit} className="rounded bg-red-600 px-3 py-2 text-white">
                破棄する
              </button>
            </div>
          </div>
        )}
        <p className="text-xs text-neutral-500">
          {pattern.weekdays.length ? `${pattern.weekdays.map((w) => WEEKDAY_LABELS[w]).join(' ')}曜日に自動で使用` : '曜日の割り当てなし'}
          {editing && '　・空いている時間をタップで追加、長押しで移動'}
        </p>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>

      <div className="px-2 pt-3">
        <TimeGrid
          nowMin={null}
          memoFit="height"
          columns={[
            {
              key: 'pattern',
              items,
              weight: 1,
              onTapEmpty: editing
                ? (startMin) =>
                    setSheet({
                      kind: 'new',
                      item: toSheetItem({
                        id: crypto.randomUUID(),
                        title: '',
                        startMin,
                        endMin: endFor(startMin, 60),
                        memo: null,
                        marker: null,
                        centerPin: false,
                      }),
                    })
                : null,
              onTapItem: (item) => setSheet(editing ? { kind: 'edit', item: toSheetItem(item) } : { kind: 'view', item }),
              onMove: editing
                ? (item, startMin) => upsert({ ...item, startMin, endMin: startMin + item.endMin - item.startMin })
                : null,
              emptyHint: editing ? '空いている時間をタップして追加' : '「編集」から予定を追加できます',
            },
          ]}
        />
      </div>

      <ScheduleItemSheet
        target={sheet}
        onClose={() => setSheet(null)}
        onSave={(item) => {
          setSheet(null)
          upsert(fromSheetItem(item))
        }}
        onDelete={(id) => {
          setSheet(null)
          setItems((draft ?? []).filter((i) => i.id !== id))
        }}
      />
    </div>
  )
}
