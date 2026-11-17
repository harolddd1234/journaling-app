import type { SchedulePatternRecord } from '@/db/types'
import { BottomSheet } from '@/components/BottomSheet'
import { WEEKDAY_LABELS } from '@/lib/schedule'

interface PatternPickerSheetProps {
  open: boolean
  patterns: SchedulePatternRecord[]
  currentPatternId: string | null
  /** Show "曜日の割り当てに戻す" (manually set, and today or later). */
  canRevert: boolean
  onPick: (patternId: string | null) => void
  onRevert: () => void
  onClose: () => void
}

export function PatternPickerSheet({
  open,
  patterns,
  currentPatternId,
  canRevert,
  onPick,
  onRevert,
  onClose,
}: PatternPickerSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} ariaLabel="この日のパターン">
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">この日のパターン</span>
          <button type="button" onClick={onClose} className="-m-2 p-2 text-sm underline">
            閉じる
          </button>
        </div>
        <p className="text-xs text-neutral-500">
          選ぶと、その時点のパターンの内容をこの日の理想として保存します（選び直すと最新の内容になります）。
        </p>
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {patterns.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onPick(p.id)}
                className="flex w-full items-center justify-between py-3 text-left"
              >
                <span className="text-sm">
                  {currentPatternId === p.id ? '● ' : '○ '}
                  {p.name}
                </span>
                <span className="text-xs text-neutral-400">
                  {p.weekdays.length ? p.weekdays.map((w) => WEEKDAY_LABELS[w]).join(' ') : '曜日なし'}
                </span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => onPick(null)} className="w-full py-3 text-left text-sm">
              {currentPatternId === null ? '● ' : '○ '}なし（理想を空にする）
            </button>
          </li>
        </ul>
        {canRevert && (
          <button type="button" onClick={onRevert} className="w-full py-2 text-center text-sm underline">
            曜日の割り当てに戻す
          </button>
        )}
      </div>
    </BottomSheet>
  )
}
