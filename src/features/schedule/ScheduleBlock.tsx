import type { ScheduleItem } from '@/db/types'
import { blockContent, formatMin, formatRange, type MemoFit } from '@/lib/schedule'
import { blockMarkerClasses } from './markerStyles'

// Spelled out so Tailwind sees every class.
const MEMO_CLAMP = { 1: 'line-clamp-1', 2: 'line-clamp-2', 3: 'line-clamp-3' } as const

interface ScheduleBlockProps {
  item: ScheduleItem
  lane: number
  lanes: number
  /** Narrow lane: show the title only. */
  compact: boolean
  /** How the memo fits the height (pattern view vs day view). */
  memoFit: MemoFit
  /** Drag offset in px while this block is being dragged. */
  dragDy: number | null
  /** Start (minutes) it would land on, shown while dragging. */
  dragStartMin: number | null
}

export function ScheduleBlock({ item, lane, lanes, compact, memoFit, dragDy, dragStartMin }: ScheduleBlockProps) {
  const height = item.endMin - item.startMin
  const dragging = dragDy !== null
  // 1px = 1 minute. Content drops from the bottom line up as height shrinks.
  const { showTime, memoLines, memoMark } = blockContent(height, compact, !!item.memo?.trim(), memoFit)
  return (
    <div
      data-item-id={item.id}
      className={`absolute overflow-hidden rounded border-l-4 px-1 py-0.5 text-xs leading-4 ${blockMarkerClasses(
        item.marker,
        item.centerPin,
      )} ${dragging ? 'z-20 scale-[1.03] shadow-lg ring-2 ring-neutral-900/30 dark:ring-white/40' : 'z-10'}`}
      style={{
        top: item.startMin,
        height: Math.max(height - 1, 1),
        left: `calc(${(lane / lanes) * 100}% + 1px)`,
        width: `calc(${100 / lanes}% - 2px)`,
        transform: dragging ? `translateY(${dragDy}px)` : undefined,
      }}
    >
      <div className="flex items-start gap-0.5">
        <span className="min-w-0 flex-1 truncate font-medium">
          {item.title}
          {item.centerPin && <span className="sr-only">（センターピン）</span>}
        </span>
        {memoMark === 'icon' && (
          <span role="img" aria-label="メモあり" className="shrink-0">
            📝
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
      {memoLines > 0 && !dragging && (
        <div className={`${MEMO_CLAMP[memoLines as 1 | 2 | 3]} break-words opacity-70`}>{item.memo}</div>
      )}
      {memoMark === 'corner' && (
        <>
          <span
            aria-hidden
            className="pointer-events-none absolute right-0 bottom-0 h-2.5 w-2.5 bg-neutral-900/45 [clip-path:polygon(100%_0,100%_100%,0_100%)] dark:bg-white/50"
          />
          <span className="sr-only">メモあり</span>
        </>
      )}
    </div>
  )
}
