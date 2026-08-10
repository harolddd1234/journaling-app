import { useLiveQuery } from 'dexie-react-hooks'
import { ensureHabitsSeeded, getHabits, updateHabit } from '@/db/habits'
import type { HabitRecord } from '@/db/types'
import { useEffect, useState } from 'react'

interface HabitSettingsFormProps {
  onBack: () => void
}

export function HabitSettingsForm({ onBack }: HabitSettingsFormProps) {
  useEffect(() => {
    void ensureHabitsSeeded()
  }, [])

  const habits = useLiveQuery(() => getHabits(), [])

  return (
    <div className="space-y-6 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">習慣設定</h1>
        <button type="button" onClick={onBack} className="underline">
          戻る
        </button>
      </header>

      {!habits ? (
        <p className="text-sm text-neutral-500">読み込み中...</p>
      ) : (
        <ul className="space-y-2">
          {habits.map((habit) => (
            <HabitSlot key={habit.habitId} habit={habit} />
          ))}
        </ul>
      )}
    </div>
  )
}

// Local state is seeded once from `habit` (via useState's lazy initializer) and
// never re-synced from it afterward. This app has no other writer for these
// fields, so re-syncing on every live-query echo only reintroduces the
// IME-breaking round trip; typing here is the sole source of truth going forward.
function HabitSlot({ habit }: { habit: HabitRecord }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(habit.name)
  const [attackCriteria, setAttackCriteria] = useState(habit.attackCriteria)
  const [defenseCriteria, setDefenseCriteria] = useState(habit.defenseCriteria)

  const summary = [
    attackCriteria && `攻: ${attackCriteria}`,
    defenseCriteria && `守: ${defenseCriteria}`,
  ]
    .filter(Boolean)
    .join('　/　')

  return (
    <li className="rounded border border-neutral-200 dark:border-neutral-800">
      <div className="flex items-center gap-2 p-3">
        <input
          type="checkbox"
          checked={habit.active}
          onChange={(e) => void updateHabit(habit.habitId, { active: e.target.checked })}
        />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
        >
          <span className="min-w-0">
            <span className="block truncate text-sm">{name || '習慣名未設定'}</span>
            {summary && <span className="block truncate text-xs text-neutral-500">{summary}</span>}
          </span>
          <span className="shrink-0 text-xs text-neutral-400">{open ? '閉じる' : '編集'}</span>
        </button>
      </div>
      {open && (
        <div className="space-y-2 border-t border-neutral-200 p-3 dark:border-neutral-800">
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              void updateHabit(habit.habitId, { name: e.target.value })
            }}
            placeholder="習慣名"
            className="w-full rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
          <input
            type="text"
            value={attackCriteria}
            onChange={(e) => {
              setAttackCriteria(e.target.value)
              void updateHabit(habit.habitId, { attackCriteria: e.target.value })
            }}
            placeholder="攻め目標（例: 30分運動する）"
            className="w-full rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
          <input
            type="text"
            value={defenseCriteria}
            onChange={(e) => {
              setDefenseCriteria(e.target.value)
              void updateHabit(habit.habitId, { defenseCriteria: e.target.value })
            }}
            placeholder="守り目標（例: 5分だけでも体を動かす）"
            className="w-full rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
        </div>
      )}
    </li>
  )
}
