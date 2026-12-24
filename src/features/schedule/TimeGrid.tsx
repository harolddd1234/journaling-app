import { useEffect, useRef, useState } from 'react'
import type { ScheduleItem } from '@/db/types'
import { clampMovedStart, DAY_MINUTES, DAY_START_HOUR, layoutLanes, snapDelta, snapStart, type MemoFit } from '@/lib/schedule'
import { ScheduleBlock } from './ScheduleBlock'
import { useTimelineGestures } from './useTimelineGestures'

/** Lanes narrower than this show the title only. */
// 60 (was 70), kept as the user-decided threshold (2026-11-17). At
// ideal:actual = 1:1 two overlapping items are ~81px on an iPhone and show
// their time; three (~54px) fall back to title only.
const COMPACT_LANE_PX = 60

export interface TimeGridColumn<T extends ScheduleItem = ScheduleItem> {
  key: string
  /** Heading drawn by TimeGridHeader. */
  label?: string
  items: T[]
  /** Flex weight (the day view uses ideal:actual = 1:1). */
  weight: number
  /** Tap on empty space creates (startMin snapped to 30 min). Null = no-op. */
  onTapEmpty: ((startMin: number) => void) | null
  onTapItem: (item: T) => void
  /** Long-press drag to move. Null = items can't be dragged. */
  onMove: ((item: T, startMin: number) => void) | null
  /** Striped "can't enter" look (future days on the actual column). */
  disabled?: boolean
  /** Placeholder shown while the column has no items. */
  emptyHint?: string
}

interface TimeGridProps {
  columns: TimeGridColumn[]
  /** Minutes since 5:00 for the red "now" line, or null to hide it. */
  nowMin: number | null
  /** How block memos fit their height. Default: the day view's rule. */
  memoFit?: MemoFit
}

const HOURS = Array.from({ length: 24 }, (_, i) => i)

function hourLabel(i: number): string {
  const h = (DAY_START_HOUR + i) % 24
  return h < DAY_START_HOUR ? `翌${h}` : `${h}:00`
}

/**
 * Column headings with exactly the grid's horizontal structure (same time-axis
 * spacer, gap and flex weights), so the two can't drift apart when the ratio
 * changes. Rendered separately because it lives in the page's sticky header.
 */
export function TimeGridHeader({ columns }: { columns: Pick<TimeGridColumn, 'key' | 'label' | 'weight'>[] }) {
  return (
    <div className="flex text-xs text-neutral-500">
      <div className="w-9 shrink-0" />
      <div className="flex min-w-0 flex-1 gap-1">
        {columns.map((c) => (
          <div key={c.key} className="min-w-0 truncate" style={{ flex: `${c.weight} 1 0%` }}>
            {c.label}
          </div>
        ))}
      </div>
    </div>
  )
}

export function TimeGrid({ columns, nowMin, memoFit = 'dayView' }: TimeGridProps) {
  return (
    <div className="relative flex select-none" style={{ height: DAY_MINUTES, WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}>
      <div className="relative w-9 shrink-0 text-[10px] text-neutral-400">
        {HOURS.map((i) => (
          <div key={i} className="absolute right-1 -translate-y-1/2" style={{ top: i * 60 }}>
            {i === 0 ? '' : hourLabel(i)}
          </div>
        ))}
      </div>
      <div className="relative flex min-w-0 flex-1 gap-1">
        {/* hour / half-hour lines behind the columns */}
        <div className="pointer-events-none absolute inset-0">
          {HOURS.map((i) => (
            <div key={i}>
              <div
                className={`absolute inset-x-0 border-t ${
                  i === 19 ? 'border-neutral-400 dark:border-neutral-500' : 'border-neutral-200 dark:border-neutral-800'
                }`}
                style={{ top: i * 60 }}
              />
              <div
                className="absolute inset-x-0 border-t border-dashed border-neutral-100 dark:border-neutral-900"
                style={{ top: i * 60 + 30 }}
              />
            </div>
          ))}
        </div>
        {columns.map((c) => (
          <Column key={c.key} column={c} memoFit={memoFit} />
        ))}
        {nowMin !== null && (
          <div className="pointer-events-none absolute inset-x-0 z-30 border-t-2 border-red-500" style={{ top: nowMin }}>
            <div className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-red-500" />
          </div>
        )}
      </div>
    </div>
  )
}

function Column({ column, memoFit }: { column: TimeGridColumn; memoFit: MemoFit }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(150)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const byId = new Map(column.items.map((i) => [i.id, i]))
  const lanes = layoutLanes(column.items)
  // Always listening: tapping an item opens it even on read-only columns.
  const drag = useTimelineGestures(ref, true, column.onMove !== null, {
    onTapEmpty: (y) => column.onTapEmpty?.(snapStart(y)),
    onTapItem: (id) => {
      const it = byId.get(id)
      if (it) column.onTapItem(it)
    },
    onDrop: (id, dy) => {
      const it = byId.get(id)
      if (!it || !column.onMove) return
      const start = clampMovedStart(it.startMin, it.endMin, snapDelta(dy))
      if (start !== it.startMin) column.onMove(it, start)
    },
  })

  return (
    <div
      ref={ref}
      className="relative min-w-0"
      style={{
        flex: `${column.weight} 1 0%`,
        touchAction: drag ? 'none' : 'pan-y',
        backgroundImage: column.disabled
          ? 'repeating-linear-gradient(135deg, rgb(127 127 127 / 0.12) 0 6px, transparent 6px 12px)'
          : undefined,
      }}
    >
      {column.items.length === 0 && column.emptyHint && (
        <p className="pointer-events-none absolute inset-x-0 top-2 px-1 text-center text-[11px] text-neutral-400">
          {column.emptyHint}
        </p>
      )}
      {column.items.map((it) => {
        const lane = lanes.get(it.id) ?? { lane: 0, lanes: 1 }
        const dragging = drag?.itemId === it.id
        return (
          <ScheduleBlock
            key={it.id}
            item={it}
            lane={lane.lane}
            lanes={lane.lanes}
            compact={width / lane.lanes < COMPACT_LANE_PX}
            memoFit={memoFit}
            dragDy={dragging ? drag.dy : null}
            dragStartMin={dragging ? clampMovedStart(it.startMin, it.endMin, snapDelta(drag.dy)) : null}
          />
        )
      })}
    </div>
  )
}
