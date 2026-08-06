import { cycleHabitResult } from '@/db/habitResults'
import type { HabitResultStatus } from '@/db/types'

interface TriToggleCellProps {
  date: string
  habitId: string
  status: HabitResultStatus | 'none'
}

const LABEL: Record<HabitResultStatus | 'none', string> = {
  none: '未達',
  ATTACK: '攻め達成',
  DEFENSE: '守り達成',
}

export function TriToggleCell({ date, habitId, status }: TriToggleCellProps) {
  return (
    <button
      type="button"
      aria-label={`${date} ${LABEL[status]}`}
      onClick={() => {
        void cycleHabitResult(date, habitId)
      }}
      style={
        status === 'DEFENSE'
          ? {
              backgroundImage:
                'repeating-linear-gradient(45deg, #f59e0b 0, #f59e0b 3px, transparent 3px, transparent 6px)',
            }
          : undefined
      }
      className={`h-9 w-9 shrink-0 rounded border border-neutral-300 dark:border-neutral-700 ${
        status === 'ATTACK' ? 'bg-emerald-500' : 'bg-transparent'
      }`}
    />
  )
}
