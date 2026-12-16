import { useState } from 'react'
import type { HealthLog } from '@/db/types'
import { ScoreInput } from '@/components/ScoreInput'
import {
  ACTIVITY_START_OPTIONS,
  AWAKENINGS_LABELS,
  AWAKENINGS_OPTIONS,
  hasSleepDiary,
  SLEEP_LATENCY_OPTIONS,
  sleepDiaryWarnings,
  WASO_OPTIONS,
} from '@/lib/sleepDiary'
import { MinutesChoiceInput } from './MinutesChoiceInput'

interface SleepDiarySectionProps {
  value: HealthLog
  patch: (partial: Partial<HealthLog>) => void
}

// 睡眠日誌（詳細・任意）(2026-12-16, spec ◎体調ログ). Closed unless the day
// already has one of the 4 diary values (布団を出るまで alone doesn't open it): on a low day nothing here asks for attention.
// Until toggled by hand it follows the data (a day's values may load, or
// arrive from the other device, after this mounts). The parent remounts this
// per date (keyed), so a toggle doesn't carry over to another day.
export function SleepDiarySection({ value, patch }: SleepDiarySectionProps) {
  const [toggled, setToggled] = useState<boolean | null>(null)
  const open = toggled ?? hasSleepDiary(value)
  const setOpen = (f: (o: boolean) => boolean) => setToggled(f(open))
  const warnings = sleepDiaryWarnings(value)

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="text-sm text-neutral-500 underline"
      >
        {open ? '▾ 睡眠日誌（詳細・任意）' : '▸ 睡眠日誌（詳細・任意）'}
      </button>
      {open && (
        <div className="mt-2 space-y-3 border-l-2 border-neutral-200 pl-3 dark:border-neutral-800">
          <p className="text-xs text-neutral-400">
            二度寝したら、前の目覚めは「夜中に起きた」に数え、最後の目覚めを起床時刻に
          </p>

          <div className="space-y-1">
            <label htmlFor="inBedTime" className="text-sm font-medium text-neutral-500">
              床に入った
            </label>
            <div className="flex items-center gap-2">
              <input
                id="inBedTime"
                type="time"
                value={value.inBedTime ?? ''}
                onChange={(e) => patch({ inBedTime: e.target.value || undefined })}
                className="rounded border border-neutral-300 px-3 py-1.5 text-base dark:border-neutral-700 dark:bg-neutral-900"
              />
              {/* Shows the value it copies: the bedtime may still be yesterday's. */}
              {value.bedTime !== undefined && value.inBedTime === undefined && (
                <button
                  type="button"
                  onClick={() => patch({ inBedTime: value.bedTime })}
                  className="text-xs text-neutral-500 underline"
                >
                  {value.bedTime}を写す
                </button>
              )}
            </div>
          </div>

          <MinutesChoiceInput
            label="寝つくまで"
            value={value.sleepLatencyMin}
            options={SLEEP_LATENCY_OPTIONS}
            onChange={(v) => patch({ sleepLatencyMin: v })}
          />

          <ScoreInput
            label="夜中に起きた"
            value={value.awakeningsCount}
            options={AWAKENINGS_OPTIONS}
            labels={AWAKENINGS_LABELS}
            hint="最後の目覚めは数えない"
            onChange={(v) => patch({ awakeningsCount: v })}
          />

          <MinutesChoiceInput
            label="起きていた合計"
            value={value.wasoMin}
            options={WASO_OPTIONS}
            onChange={(v) => patch({ wasoMin: v })}
          />

          {/* activityStartMinutes (「行動開始までに要した時間」 until 2026-12-16):
              moved in here, but not counted by hasSleepDiary, so a day with
              only this value keeps the section closed (user decision). */}
          <MinutesChoiceInput
            label="布団を出るまで"
            value={value.activityStartMinutes}
            options={ACTIVITY_START_OPTIONS}
            onChange={(v) => patch({ activityStartMinutes: v })}
          />

          {warnings.map((w) => (
            <p key={w} className="text-xs text-neutral-400">
              ※{w}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
