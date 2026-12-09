import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { commitPatternChanges, getSchedulePatterns } from '@/db/schedule'
import { patternEditBlockReason, useCloudStatus } from '@/db/cloudStatus'
import type { SchedulePatternRecord } from '@/db/types'
import { scheduleToday, WEEKDAY_LABELS } from '@/lib/schedule'

interface PatternListPageProps {
  onBack: () => void
  onOpenPattern: (patternId: string) => void
}

interface DraftRow {
  id: string
  name: string
  weekdays: number[]
  /** Inline note after a weekday was taken from another pattern. */
  note: string | null
  confirmDelete: boolean
}

function toDraft(patterns: SchedulePatternRecord[]): DraftRow[] {
  return patterns.map((p) => ({ id: p.id, name: p.name, weekdays: [...p.weekdays], note: null, confirmDelete: false }))
}

function newRow(): DraftRow {
  return { id: crypto.randomUUID(), name: '', weekdays: [], note: null, confirmDelete: false }
}

function weekdayText(weekdays: number[]): string {
  return weekdays.length ? weekdays.map((w) => WEEKDAY_LABELS[w]).join(' ') : '（曜日なし）'
}

// View mode by default; "編集" opens a draft that is committed in one go
// ("完了"), which is also when past days get their ideal frozen (spec).
export function PatternListPage({ onBack, onOpenPattern }: PatternListPageProps) {
  const patterns = useLiveQuery(() => getSchedulePatterns(), [])
  const [draft, setDraft] = useState<DraftRow[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Logged in, editing waits until this device is in sync (段階④).
  const editBlocked = patternEditBlockReason(useCloudStatus())

  if (patterns === undefined) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  const editing = draft !== null
  const canCommit = editing && draft.every((r) => r.name.trim() !== '') && !saving

  function startEdit(addRow: boolean) {
    const rows = toDraft(patterns ?? [])
    setDraft(addRow ? [...rows, newRow()] : rows)
    setError(null)
  }

  function updateRow(id: string, fn: (r: DraftRow) => DraftRow) {
    setDraft((d) => d && d.map((r) => (r.id === id ? fn(r) : r)))
  }

  function toggleWeekday(id: string, w: number) {
    setDraft((d) => {
      if (!d) return d
      const row = d.find((r) => r.id === id)!
      if (row.weekdays.includes(w)) {
        return d.map((r) => (r.id === id ? { ...r, weekdays: r.weekdays.filter((x) => x !== w), note: null } : r))
      }
      // A weekday has one owner: the newest assignment wins.
      const owner = d.find((r) => r.id !== id && r.weekdays.includes(w))
      return d.map((r) => {
        if (r.id === id) {
          return {
            ...r,
            weekdays: [...r.weekdays, w].sort((a, b) => a - b),
            note: owner ? `${WEEKDAY_LABELS[w]}は『${owner.name || '名前なし'}』から移動します` : null,
          }
        }
        if (owner && r.id === owner.id) return { ...r, weekdays: r.weekdays.filter((x) => x !== w) }
        return r
      })
    })
  }

  async function commit() {
    if (!draft || !canCommit) return
    setSaving(true)
    setError(null)
    const today = scheduleToday()
    const nowIso = new Date().toISOString()
    try {
      await commitPatternChanges(today, (current) =>
        draft.map((r, i): SchedulePatternRecord => {
          const existing = current.find((p) => p.id === r.id)
          return existing
            ? { ...existing, name: r.name.trim(), weekdays: r.weekdays, sortOrder: i }
            : {
                id: r.id,
                name: r.name.trim(),
                weekdays: r.weekdays,
                items: [],
                createdDate: today,
                sortOrder: i,
                updatedAt: nowIso,
              }
        }),
      )
      setDraft(null)
    } catch {
      setError('保存に失敗しました')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`min-h-svh space-y-4 p-4 ${editing ? 'bg-amber-50 dark:bg-amber-950/30' : ''}`}>
      {editing ? (
        <div className="sticky top-0 z-10 -mx-4 -mt-4 flex items-center justify-between bg-amber-100 px-4 py-3 dark:bg-amber-900">
          <button type="button" onClick={() => setDraft(null)} className="-m-2 p-2 text-sm">
            キャンセル
          </button>
          <span className="text-sm font-medium">パターンを編集中</span>
          <button
            type="button"
            onClick={() => void commit()}
            disabled={!canCommit}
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
          <h1 className="text-base font-medium">パターン</h1>
          <button
            type="button"
            onClick={() => startEdit(false)}
            disabled={editBlocked !== null}
            className="-m-2 p-2 text-sm underline disabled:opacity-30"
          >
            編集
          </button>
        </header>
      )}

      {!editing && editBlocked !== null && <p className="text-xs text-neutral-500">{editBlocked}</p>}

      {error && <p className="text-xs text-red-600">{error}</p>}

      {!editing && (
        <>
          {patterns.length === 0 ? (
            <p className="text-sm text-neutral-500">
              理想のパターンがまだありません。「平日」「休日」のように作り、曜日を割り当てると、その曜日に自動で使われます。
            </p>
          ) : (
            <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {patterns.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onOpenPattern(p.id)}
                    className="flex w-full items-center gap-3 py-3 text-left"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                    <span className="text-xs text-neutral-500">{weekdayText(p.weekdays)}</span>
                    <span className="text-neutral-400">›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => startEdit(true)}
            disabled={editBlocked !== null}
            className="text-sm underline disabled:opacity-30"
          >
            ＋ パターンを追加
          </button>
        </>
      )}

      {editing && (
        <div className="space-y-3">
          {draft.map((r) => (
            <div key={r.id} className="space-y-2 rounded border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
              <div className="flex items-center gap-2">
                <input
                  value={r.name}
                  onChange={(e) => updateRow(r.id, (x) => ({ ...x, name: e.target.value }))}
                  placeholder="例: 平日"
                  aria-label="パターン名"
                  className="min-w-0 flex-1 rounded border border-neutral-300 bg-transparent px-2 py-2 text-base dark:border-neutral-700"
                />
                <button
                  type="button"
                  onClick={() => updateRow(r.id, (x) => ({ ...x, confirmDelete: true }))}
                  aria-label="パターンを削除"
                  className="h-11 w-11 shrink-0"
                >
                  🗑
                </button>
              </div>
              <div className="flex gap-1">
                {WEEKDAY_LABELS.map((label, w) => {
                  const on = r.weekdays.includes(w)
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleWeekday(r.id, w)}
                      className={`h-11 flex-1 rounded text-sm ${
                        on
                          ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                          : 'border border-neutral-300 dark:border-neutral-700'
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
              {r.note && <p className="text-xs text-amber-700 dark:text-amber-300">{r.note}</p>}
              {r.confirmDelete && (
                <div className="flex items-center justify-between gap-2 rounded border border-red-300 p-2 dark:border-red-800">
                  <span className="text-xs">削除しますか？（過去の日に保存済みの理想は残ります）</span>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => updateRow(r.id, (x) => ({ ...x, confirmDelete: false }))}
                      className="px-2 py-2 text-sm"
                    >
                      やめる
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft((d) => d && d.filter((x) => x.id !== r.id))}
                      className="rounded bg-red-600 px-3 py-2 text-sm text-white"
                    >
                      削除する
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
          <button type="button" onClick={() => setDraft((d) => d && [...d, newRow()])} className="text-sm underline">
            ＋ パターンを追加
          </button>
          {!canCommit && !saving && <p className="text-xs text-neutral-500">名前が空のパターンがあると完了できません。</p>}
        </div>
      )}
    </div>
  )
}
