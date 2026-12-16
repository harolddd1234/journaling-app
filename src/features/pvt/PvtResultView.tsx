import { useEffect, useState } from 'react'
import { setPvtFlags } from '@/db/pvtSessions'
import type { PvtSessionRecord } from '@/db/types'
import { compareToRecent, comparisonLines } from '@/lib/pvt'
import { usePvtSessions } from './usePvtSessions'
import { formatMs, formatScore } from './format'

interface PvtResultViewProps {
  session: PvtSessionRecord
  onClose: () => void
  onOpenList: () => void
}

// Late taps from the test must not hit these controls.
const ARM_DELAY_MS = 1000

// The result stays on black (no bright flash right after the test).
export function PvtResultView({ session, onClose, onOpenList }: PvtResultViewProps) {
  const { sessions, receiving } = usePvtSessions()
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setArmed(true), ARM_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [])

  // Flags follow the live row; the saved row covers the moment before it loads.
  const live = sessions?.find((s) => s.id === session.id) ?? session
  const autoPractice = session.isPractice
  const s = live.summary
  const timeouts = live.trials.filter((t) => t.type === 'timeout').length
  const comparison = sessions && !receiving ? compareToRecent(live, sessions) : null
  const lines = comparisonLines(comparison, timeouts)

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black text-neutral-200">
      <div className="mx-auto max-w-md space-y-6 p-6 pt-12">
        <div className="text-center">
          <p className="text-sm text-neutral-400">中央値</p>
          <p className="text-6xl tabular-nums">
            {formatMs(s.medianRtMs)}
            <span className="ml-1 text-xl text-neutral-400">ms</span>
          </p>
        </div>
        <p className="text-center text-sm text-neutral-300">
          見逃し {s.lapses355} ・ フライング {s.falseStarts} ・ スコア {formatScore(s.score)}
        </p>
        {receiving ? (
          <p className="text-center text-sm text-neutral-400">記録を受け取っています（比較はあとで表示されます）</p>
        ) : comparison?.kind === 'diff' && lines ? (
          <div className="mx-auto w-fit space-y-1 text-sm text-neutral-400">
            <p className="text-neutral-500">いつもと比べて（直近9回）</p>
            {lines.map((l) => (
              <p key={l} className="tabular-nums text-neutral-300">
                {l}
              </p>
            ))}
            <p className="text-xs text-neutral-600">スコアは1が満点</p>
          </div>
        ) : (
          lines && <p className="text-center text-sm text-neutral-400">{lines[0]}</p>
        )}

        <div className="space-y-3 text-sm">
          <label className={`flex items-center gap-2 ${armed ? '' : 'opacity-40'}`}>
            <input
              type="checkbox"
              disabled={!armed}
              checked={live.isPractice}
              onChange={(e) => void setPvtFlags(live.id, { isPractice: e.target.checked })}
            />
            練習として扱う{autoPractice && <span className="text-neutral-500">（最初の3回）</span>}
          </label>
          <label className={`flex items-center gap-2 ${armed ? '' : 'opacity-40'}`}>
            <input
              type="checkbox"
              disabled={!armed}
              checked={live.excluded}
              onChange={(e) => void setPvtFlags(live.id, { excluded: e.target.checked })}
            />
            除外する（邪魔が入ったとき）
          </label>
        </div>

        <div className={`flex justify-center gap-6 pt-6 ${armed ? '' : 'opacity-40'}`}>
          <button type="button" disabled={!armed} onClick={onOpenList} className="px-3 py-2 text-sm underline">
            記録一覧
          </button>
          <button
            type="button"
            disabled={!armed}
            onClick={onClose}
            className="rounded border border-neutral-600 px-6 py-2 text-sm"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}
