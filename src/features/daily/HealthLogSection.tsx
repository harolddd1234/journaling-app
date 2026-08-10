import type { HealthLog } from '@/db/types'
import { ScoreInput } from './ScoreInput'

interface HealthLogSectionProps {
  value: HealthLog
  // Yesterday's scores, shown only as an unselected hint (see ScoreInput).
  prevValue?: Partial<HealthLog>
  onChange: (value: HealthLog) => void
}

export function HealthLogSection({ value, prevValue, onChange }: HealthLogSectionProps) {
  function patch(partial: Partial<HealthLog>) {
    onChange({ ...value, ...partial })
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
    </div>
  )
}
