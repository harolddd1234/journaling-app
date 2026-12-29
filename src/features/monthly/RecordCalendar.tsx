import { useState } from 'react'
import { RecordMark } from '@/components/RecordMark'
import { recordMarkIn, type RoughPeriodsState } from '@/hooks/useRoughPeriods'
import { todayStr } from '@/lib/date'
import { markAriaLabel, monthGridMondayFirst, RECORD_MARK_LABEL, type RecordMark as Mark } from '@/lib/recordMarks'

interface RecordCalendarProps {
  monthId: string
  /** undefined while loading: plain rings, not tappable. */
  state: RoughPeriodsState | undefined
  onOpenDate: (date: string) => void
}

const WEEK_HEAD = ['月', '火', '水', '木', '金', '土', '日'] as const
const LEGEND_ROWS: readonly (readonly Exclude<Mark, 'future'>[])[] = [
  ['filled', 'highlightOnly', 'none'],
  ['rough', 'reviewed'],
]
const LEGEND_ID = 'record-calendar-legend'

/**
 * 記録カレンダー (spec 更新履歴 2026-12-29「◎ 月次ページの記録の印」): the
 * shown month, Monday first, never folded. Days up to today open their page;
 * future days show only a faint date. The legend opens under the heading
 * from ［?］ and closes again when the page is opened anew.
 */
export function RecordCalendar({ monthId, state, onOpenDate }: RecordCalendarProps) {
  const [legendOpen, setLegendOpen] = useState(false)
  const today = state?.today ?? todayStr()
  const cell = 'flex min-h-11 flex-col items-center justify-center gap-0.5'

  return (
    <section className="space-y-1">
      <div className="flex items-center gap-1">
        <h2 className="text-sm font-medium text-neutral-500">記録カレンダー</h2>
        {/* Right next to the heading, not at the far right where the habit tracker's ✏️ sits (UI/UX review). */}
        <button
          type="button"
          onClick={() => setLegendOpen((o) => !o)}
          aria-expanded={legendOpen}
          aria-controls={LEGEND_ID}
          aria-label="印の説明"
          className="-m-2 p-2"
        >
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-neutral-400 text-xs text-neutral-500">
            ?
          </span>
        </button>
      </div>

      {legendOpen && (
        <div id={LEGEND_ID} className="space-y-1">
          {LEGEND_ROWS.map((row) => (
            <ul key={row.join()} className="flex flex-wrap gap-x-3 gap-y-1">
              {row.map((kind) => (
                <li key={kind} className="flex items-center gap-1.5 text-xs text-neutral-500">
                  <RecordMark kind={kind} />
                  {RECORD_MARK_LABEL[kind]}
                </li>
              ))}
            </ul>
          ))}
          <p className="text-xs text-neutral-400">記録あり: ひとこと以外（体調ログ・ストーリー）に入力がある日。習慣は含みません</p>
        </div>
      )}

      <div className="grid grid-cols-7">
        {WEEK_HEAD.map((w) => (
          <div key={w} className="pb-1 text-center text-[11px] text-neutral-400">
            {w}
          </div>
        ))}
        {monthGridMondayFirst(monthId).map((date, i) => {
          if (date === null) return <div key={`lead-${i}`} />
          const dayNum = Number(date.slice(8, 10))
          const isToday = date === today
          const numClass = isToday ? 'font-bold text-neutral-900 dark:text-neutral-100' : 'text-neutral-500'
          if (date > today) {
            return (
              <div key={date} className={cell}>
                <RecordMark kind="future" />
                <span className="text-xs text-neutral-300 dark:text-neutral-700">{dayNum}</span>
              </div>
            )
          }
          if (!state) {
            return (
              <div key={date} className={cell}>
                <RecordMark kind="loading" />
                <span className={`text-xs ${numClass}`}>{dayNum}</span>
              </div>
            )
          }
          const mark = recordMarkIn(state, date)
          return (
            <button
              key={date}
              type="button"
              onClick={() => onOpenDate(date)}
              aria-label={markAriaLabel(date, mark)}
              className={cell}
            >
              <RecordMark kind={mark} />
              <span className={`text-xs ${numClass}`}>{dayNum}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
