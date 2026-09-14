import { memo } from 'react'
import type { CustomFlagLabel, HealthLog } from '@/db/types'
import { ScoreInput } from '@/components/ScoreInput'
import { YesNoInput } from './YesNoInput'

interface HealthLogSectionProps {
  value: HealthLog
  // Yesterday's scores, shown only as an unselected hint (see ScoreInput).
  prevValue?: Partial<HealthLog>
  onChange: (value: HealthLog) => void
  customFlagLabels: CustomFlagLabel[]
}

function clampMinutes(n: number): number {
  return Math.min(99, Math.max(0, Math.round(n)))
}

// memo: no IME text fields here (time/number/score buttons), but this keeps a
// save-status re-render of DailyPage from re-rendering the whole section.
// Relies on DailyPage passing a memoized `customFlagLabels`.
export const HealthLogSection = memo(function HealthLogSection({
  value,
  prevValue,
  onChange,
  customFlagLabels,
}: HealthLogSectionProps) {
  function patch(partial: Partial<HealthLog>) {
    onChange({ ...value, ...partial })
  }

  function patchFlag(index: number, flagValue: boolean | undefined) {
    const next = [...value.customFlags]
    next[index] = flagValue
    patch({ customFlags: next })
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-4">
        <div className="flex-1 space-y-1">
          <label htmlFor="bedTime" className="text-sm font-medium text-neutral-500">
            就寝時刻
          </label>
          <input
            id="bedTime"
            type="time"
            value={value.bedTime ?? ''}
            onChange={(e) => patch({ bedTime: e.target.value || undefined })}
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
        </div>
        <div className="flex-1 space-y-1">
          <label htmlFor="wakeTime" className="text-sm font-medium text-neutral-500">
            起床時刻
          </label>
          <input
            id="wakeTime"
            type="time"
            value={value.wakeTime ?? ''}
            onChange={(e) => patch({ wakeTime: e.target.value || undefined })}
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="activityStartMinutes" className="text-sm font-medium text-neutral-500">
          行動開始までに要した時間
        </label>
        <div className="flex items-center gap-2">
          <input
            id="activityStartMinutes"
            type="number"
            inputMode="numeric"
            min={0}
            max={99}
            value={value.activityStartMinutes ?? ''}
            onChange={(e) => {
              const raw = e.target.value
              if (raw === '') {
                patch({ activityStartMinutes: undefined })
                return
              }
              const n = Number(raw)
              if (Number.isNaN(n)) return
              patch({ activityStartMinutes: clampMinutes(n) })
            }}
            className="w-20 rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
          <span className="text-sm text-neutral-500">分</span>
        </div>
      </div>

      <ScoreInput
        label="睡眠の質"
        value={value.sleepQuality}
        prevValue={prevValue?.sleepQuality}
        onChange={(v) => patch({ sleepQuality: v })}
      />
      <ScoreInput
        label="起床時の体調"
        value={value.morningCondition}
        prevValue={prevValue?.morningCondition}
        onChange={(v) => patch({ morningCondition: v })}
      />
      <ScoreInput
        label="やる気・意欲"
        value={value.motivation}
        prevValue={prevValue?.motivation}
        onChange={(v) => patch({ motivation: v })}
      />
      <ScoreInput
        label="1日の満足度"
        value={value.moodScore}
        prevValue={prevValue?.moodScore}
        onChange={(v) => patch({ moodScore: v })}
      />
      <ScoreInput
        label="集中力"
        value={value.focusScore}
        prevValue={prevValue?.focusScore}
        onChange={(v) => patch({ focusScore: v })}
      />
      <ScoreInput
        label="飲酒量"
        value={value.alcoholAmount}
        prevValue={prevValue?.alcoholAmount}
        onChange={(v) => patch({ alcoholAmount: v })}
        options={[0, 1, 2, 3]}
        labels={['0', '1', '2', '3+']}
      />
      {customFlagLabels.map((flag, i) =>
        flag.visible && flag.label.trim() !== '' ? (
          <YesNoInput
            key={i}
            label={flag.label}
            value={value.customFlags[i]}
            prevValue={prevValue?.customFlags?.[i]}
            onChange={(v) => patchFlag(i, v)}
          />
        ) : null,
      )}
    </div>
  )
})
