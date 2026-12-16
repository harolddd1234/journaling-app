import { setPvtFlags } from '@/db/pvtSessions'
import type { PvtSessionRecord } from '@/db/types'
import { pvtSlotLabel } from '@/lib/pvt'
import { formatMs, formatScore } from './format'
import { usePvtSessions } from './usePvtSessions'

interface PvtListPageProps {
  onBack: () => void
}

// Only the sessions taken: no empty 回, streaks or rates (spec ◎反応時間テスト).
export function PvtListPage({ onBack }: PvtListPageProps) {
  const { sessions, receiving } = usePvtSessions()

  return (
    <div className="space-y-4 p-4">
      <header className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="-m-2 p-2 text-sm underline">
          戻る
        </button>
        <h1 className="text-base font-medium">反応テストの記録</h1>
        <span className="w-8" aria-hidden="true" />
      </header>

      {sessions === undefined ? (
        <p className="text-sm text-neutral-500">読み込み中...</p>
      ) : receiving ? (
        <p className="text-sm text-neutral-500">
          クラウドから記録を受け取っています。受け取りが終わると表示されます（ネットにつながると受け取ります）。
        </p>
      ) : sessions.length === 0 ? (
        <p className="text-sm text-neutral-500">まだ記録はありません</p>
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {sessions.map((s) => (
            <SessionRow key={s.id} s={s} />
          ))}
        </ul>
      )}
    </div>
  )
}

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`rounded border px-2 py-1 text-xs ${
        on
          ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
          : 'border-neutral-300 text-neutral-500 dark:border-neutral-700'
      }`}
    >
      {label}
    </button>
  )
}

function SessionRow({ s }: { s: PvtSessionRecord }) {
  const time = s.startedAt.slice(11, 16)
  const badges = [
    s.status === 'aborted' ? '中断' : null,
    s.device.inputType !== 'touch' ? 'PC' : null,
  ].filter((b): b is string => b !== null)
  const sum = s.summary
  return (
    <li className="space-y-1 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm">
          {s.date.slice(5).replace('-', '/')} {time}
          <span className="ml-2 text-xs text-neutral-500">{pvtSlotLabel(s.slot)}</span>
          {badges.map((b) => (
            <span key={b} className="ml-2 rounded bg-neutral-100 px-1.5 text-xs text-neutral-500 dark:bg-neutral-800">
              {b}
            </span>
          ))}
        </span>
        <span className="text-sm tabular-nums">{formatMs(sum.medianRtMs)}ms</span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-neutral-500">
          見逃し {sum.lapses355} ・ フライング {sum.falseStarts} ・ スコア {formatScore(sum.score)}
        </span>
        {s.status === 'completed' && (
          <span className="flex shrink-0 gap-1">
            <Toggle on={s.isPractice} label="練習" onChange={(on) => void setPvtFlags(s.id, { isPractice: on })} />
            <Toggle on={s.excluded} label="除外" onChange={(on) => void setPvtFlags(s.id, { excluded: on })} />
          </span>
        )}
      </div>
    </li>
  )
}
