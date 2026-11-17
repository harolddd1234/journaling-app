import type { ScheduleItem } from '@/db/types'
import { formatMin, formatRange } from '@/lib/schedule'
import { MARKER_CLASSES } from './markerStyles'

interface ScheduleBlockProps {
  item: ScheduleItem
  lane: number
  lanes: number
  /** Narrow lane: show the title only. */
  compact: boolean
  /** Drag offset in px while this block is being dragged. */
  dragDy: number | null
  /** Start (minutes) it would land on, shown while dragging. */
  dragStartMin: number | null
}

export function ScheduleBlock({ item, lane, lanes, compact, dragDy, dragStartMin }: ScheduleBlockProps) {
  const height = item.endMin - item.startMin
  const dragging = dragDy !== null
  // 1px = 1 minute. Content drops from the bottom line up as height shrinks.
  const showTime = !compact && height >= 45
  const showMemo = !compact && height >= 75 && item.memo
  return (
    <div
      data-item-id={item.id}
      className={`absolute overflow-hidden rounded border-l-4 px-1 py-0.5 text-xs leading-4 ${
        MARKER_CLASSES[item.marker ?? 'none']
      } ${dragging ? 'z-20 scale-[1.03] shadow-lg ring-2 ring-neutral-900/30 dark:ring-white/40' : 'z-10'}`}
      style={{
        top: item.startMin,
        height: Math.max(height - 1, 1),
        left: `calc(${(lane / lanes) * 100}% + 1px)`,
        width: `calc(${100 / lanes}% - 2px)`,
        transform: dragging ? `translateY(${dragDy}px)` : undefined,
      }}
    >
      <div className="flex items-start gap-0.5">
        <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
        {item.centerPin && (
          <span aria-label="センターピン" className="shrink-0">
            📌
          </span>
        )}
      </div>
      {dragging && dragStartMin !== null ? (
        <div className="truncate font-medium">
          → {formatMin(dragStartMin)}
        </div>
      ) : (
        showTime && <div className="truncate opacity-80">{formatRange(item.startMin, item.endMin)}</div>
      )}
      {showMemo && !dragging && <div className="line-clamp-3 break-words opacity-70">{item.memo}</div>}
    </div>
  )
}
