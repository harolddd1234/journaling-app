import { useState } from 'react'
import { addMonths, daysInMonth, toMonthId } from '@/lib/date'
import type { ImportDateRange } from './importData'

interface RangeCalendarProps {
  min: string
  max: string
  datesWithData: Set<string>
  value: ImportDateRange | null
  onChange: (range: ImportDateRange | null) => void
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

function md(dateStr: string): string {
  const [, m, d] = dateStr.split('-')
  return `${Number(m)}/${Number(d)}`
}

function ymd(dateStr: string): string {
  const [y, m, d] = dateStr.split('-')
  return `${y}/${Number(m)}/${Number(d)}`
}

function firstWeekdayOfMonth(monthId: string): number {
  const [y, m] = monthId.split('-').map(Number)
  return new Date(y, m - 1, 1).getDay()
}

export function RangeCalendar({ min, max, datesWithData, value, onChange }: RangeCalendarProps) {
  const [monthCursor, setMonthCursor] = useState(() => toMonthId(value?.end ?? max))
  const [anchor, setAnchor] = useState<string | null>(null)

  const minMonth = toMonthId(min)
  const maxMonth = toMonthId(max)
  const days = daysInMonth(monthCursor)
  const lead = firstWeekdayOfMonth(monthCursor)

  function handleClick(date: string) {
    if (date < min || date > max) return
    if (anchor === null) {
      setAnchor(date)
      onChange(null)
      return
    }
    if (date < anchor) {
      setAnchor(date)
      return
    }
    onChange({ start: anchor, end: date })
    setAnchor(null)
  }

  function clear() {
    setAnchor(null)
    onChange(null)
  }

  const spansYears = value && value.start.slice(0, 4) !== value.end.slice(0, 4)
  let statusText: string
  if (anchor !== null) statusText = `開始日 ${md(anchor)} — 終了日を選んでください`
  else if (value) statusText = spansYears ? `${ymd(value.start)} – ${ymd(value.end)}` : `${md(value.start)} – ${md(value.end)}`
  else statusText = '全期間（範囲の指定なし）'

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="前の月"
          disabled={monthCursor <= minMonth}
          onClick={() => setMonthCursor(addMonths(monthCursor, -1))}
          className="h-9 w-9 rounded text-lg disabled:opacity-30"
        >
          ‹
        </button>
        <span className="text-sm font-medium">
          {monthCursor.split('-')[0]}年{Number(monthCursor.split('-')[1])}月
        </span>
        <button
          type="button"
          aria-label="次の月"
          disabled={monthCursor >= maxMonth}
          onClick={() => setMonthCursor(addMonths(monthCursor, 1))}
          className="h-9 w-9 rounded text-lg disabled:opacity-30"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 text-center text-xs text-neutral-400">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-1">
            {w}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {days.map((date) => {
          const outOfBounds = date < min || date > max
          const inRange = value !== null && date >= value.start && date <= value.end
          const isAnchor = anchor === date
          const hasData = datesWithData.has(date)
          const active = inRange || isAnchor
          return (
            <button
              key={date}
              type="button"
              disabled={outOfBounds}
              onClick={() => handleClick(date)}
              aria-label={date}
              aria-pressed={active}
              className={[
                'relative h-11 rounded text-sm transition-colors',
                outOfBounds ? 'opacity-30' : 'active:bg-emerald-100 dark:active:bg-emerald-900',
                active ? 'bg-emerald-600 font-semibold text-white' : 'text-neutral-800 dark:text-neutral-100',
              ].join(' ')}
            >
              {Number(date.split('-')[2])}
              {hasData && (
                <span
                  className={`absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${
                    active ? 'bg-white/90' : 'bg-emerald-500'
                  }`}
                />
              )}
            </button>
          )
        })}
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="text-neutral-500">{statusText}</span>
        {(value !== null || anchor !== null) && (
          <button type="button" onClick={clear} className="underline">
            クリア
          </button>
        )}
      </div>
    </div>
  )
}
