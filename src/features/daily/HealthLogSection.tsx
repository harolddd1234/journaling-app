import { memo, useId, useState } from 'react'
import type { CustomFlagLabel, HealthLog } from '@/db/types'
import { ScoreInput } from '@/components/ScoreInput'
import { applyCaffeineRules, HEALTH_INPUT_FIELDS, isShownCustomFlag } from '@/lib/healthLog'
import { SLEEP_QUALITY_NOTE, SLEEP_QUALITY_WORDS } from '@/lib/sleepDiary'
import { TimeBandInput } from './TimeBandInput'
import { YesNoInput } from './YesNoInput'
import { SleepDiarySection } from './SleepDiarySection'

interface HealthLogSectionProps {
  value: HealthLog
  // Yesterday's scores, shown only as an unselected hint (see ScoreInput).
  prevValue?: Partial<HealthLog>
  onChange: (value: HealthLog) => void
  customFlagLabels: CustomFlagLabel[]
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
    onChange(applyCaffeineRules({ ...value, ...partial }))
  }

  // 睡眠の質の「i」 (2026-12-16): the scale words and the note open only on
  // demand (nothing beside the label moves when a value is picked).
  const [sleepNoteOpen, setSleepNoteOpen] = useState(false)
  const sleepNoteId = useId()

  // Stored empty slots are null (v11); YesNoInput speaks undefined for
  // "not entered", so convert at this boundary in both directions.
  function patchFlag(index: number, flagValue: boolean | undefined) {
    const next = [...value.customFlags]
    next[index] = flagValue ?? null
    patch({ customFlags: next })
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-4">
        <div data-field="bedTime" className="flex-1 space-y-1">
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
        <div data-field="wakeTime" className="flex-1 space-y-1">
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

      {/* 布団を出るまで (activityStartMinutes) lives inside this since 2026-12-16. */}
      <SleepDiarySection value={value} patch={patch} />

      {HEALTH_INPUT_FIELDS.map((field) =>
        field.kind === 'scale' ? (
          <div key={field.key} data-field={field.key}>
            <ScoreInput
              label={field.label}
              hint={field.hint}
              value={value[field.key]}
              prevValue={prevValue?.[field.key]}
              onChange={(v) => patch({ [field.key]: v })}
              options={field.options}
              labels={field.labels}
              {...(field.key === 'sleepQuality'
                ? {
                    labelExtra: (
                      // 44px tap area around a 16px icon; the negative margins
                      // keep the row's height and the icon right by the label.
                      <button
                        type="button"
                        aria-label="睡眠の質の評価のしかた"
                        aria-expanded={sleepNoteOpen}
                        aria-controls={sleepNoteId}
                        onClick={() => setSleepNoteOpen((o) => !o)}
                        className={`-my-3 -ml-2.5 -mr-3.5 inline-flex h-11 w-11 items-center justify-center ${
                          sleepNoteOpen ? 'text-neutral-800 dark:text-neutral-200' : 'text-neutral-500'
                        }`}
                      >
                        <InfoIcon filled={sleepNoteOpen} />
                      </button>
                    ),
                  }
                : {})}
            />
            {field.key === 'sleepQuality' && sleepNoteOpen && (
              <div
                id={sleepNoteId}
                className="mt-1 space-y-0.5 border-l-2 border-neutral-300 pl-3 text-xs text-neutral-500 dark:border-neutral-700"
              >
                <p className="flex flex-wrap gap-x-3">
                  {Object.entries(SLEEP_QUALITY_WORDS).map(([n, word]) => (
                    <span key={n} className="whitespace-nowrap">
                      {n}
                      {word}
                    </span>
                  ))}
                </p>
                <p>{SLEEP_QUALITY_NOTE}</p>
              </div>
            )}
          </div>
        ) : // 0杯の日は時間帯を聞かない(選択済みの値は applyCaffeineRules が解除する)。
        value.caffeineAmount === 0 ? null : (
          <div key={field.key} data-field={field.key}>
            <TimeBandInput
              label={field.label}
              hint={field.hint}
              value={value[field.key]}
              prevValue={prevValue?.[field.key]}
              onChange={(v) => patch({ [field.key]: v })}
            />
          </div>
        ),
      )}
      {customFlagLabels.map((flag, i) =>
        isShownCustomFlag(flag) ? (
          <div key={i} data-field={`customFlags.${i}`}>
            <YesNoInput
              label={flag.label}
              value={value.customFlags[i] ?? undefined}
              prevValue={prevValue?.customFlags?.[i] ?? undefined}
              onChange={(v) => patchFlag(i, v)}
            />
          </div>
        ) : null,
      )}
    </div>
  )
})

// Circled "i" (information). Inline SVG: no icon library in this app.
function InfoIcon({ filled }: { filled: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" className="shrink-0">
      <circle cx="8" cy="8" r="7" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" />
      <circle cx="8" cy="4.75" r="1" className={filled ? 'fill-white dark:fill-neutral-900' : 'fill-current'} />
      <rect
        x="7.25"
        y="6.75"
        width="1.5"
        height="5"
        rx="0.75"
        className={filled ? 'fill-white dark:fill-neutral-900' : 'fill-current'}
      />
    </svg>
  )
}
