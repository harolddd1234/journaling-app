import { useEffect, useLayoutEffect, useRef, useState, type TouchEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  deleteActualItem,
  getScheduleDay,
  getSchedulePatterns,
  revertDayToAuto,
  saveActualItem,
  switchDayPattern,
} from '@/db/schedule'
import type { ActualItem } from '@/db/types'
import { addDays } from '@/lib/date'
import {
  DAY_START_HOUR,
  endFor,
  formatDateLabel,
  minutesIntoScheduleDay,
  resolveIdeal,
  scheduleDateOf,
  snapStart,
  swipeDirection,
} from '@/lib/schedule'
import { TimeGrid, TimeGridHeader, type TimeGridColumn } from './TimeGrid'
import { ScheduleItemSheet, type SheetTarget } from './ScheduleItemSheet'
import { PatternPickerSheet } from './PatternPickerSheet'

interface ScheduleDayPageProps {
  date: string
  onChangeDate: (date: string) => void
  onBack: () => void
  /** Gets the minute (since 5:00) at the top of the view, to restore on return. */
  onOpenPatterns: (viewMin: number) => void
  /** Minute to show at the top on mount (back from the pattern pages); null = 5:00. */
  restoreViewMin: number | null
}

/** Gap kept between the sticky header and the grid's top edge. */
const VIEW_TOP_GAP_PX = 8

// Equal widths (user request 2026-11-17; was 4:6, then 3:2). Kept as two
// constants in case the ratio is tuned again.
const IDEAL_WEIGHT = 1
const ACTUAL_WEIGHT = 1

function newActual(startMin: number): ActualItem {
  return {
    id: crypto.randomUUID(),
    title: '',
    startMin,
    endMin: endFor(startMin, 60),
    memo: null,
    marker: null,
    centerPin: false,
    idealItemId: null,
  }
}

/** Re-renders every 30s so the "today" boundary and now-line stay current. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])
  return now
}

export function ScheduleDayPage({ date, onChangeDate, onBack, onOpenPatterns, restoreViewMin }: ScheduleDayPageProps) {
  const now = useNow()
  const today = scheduleDateOf(now)
  const isFuture = date > today
  const isToday = date === today

  const patterns = useLiveQuery(() => getSchedulePatterns(), [])
  // null instead of undefined so "loaded, no row" differs from "loading".
  const day = useLiveQuery(async () => (await getScheduleDay(date)) ?? null, [date])

  const [sheet, setSheet] = useState<SheetTarget | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [slide, setSlide] = useState<'left' | 'right' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)

  const loaded = patterns !== undefined && day !== undefined

  // Scroll once per mount, after loading (2026-12-24): 5:00 when opened from
  // the monthly page, the remembered minute when back from the pattern pages.
  // Never jumps to the current time (it pulled users away mid-edit). Date
  // changes keep the scroll position: useLiveQuery keeps returning the previous
  // day while the next loads and the grid has a fixed height. Remounting the
  // whole page per date (e.g. key={date}) would break that.
  const scrolledRef = useRef(false)
  useLayoutEffect(() => {
    if (!loaded || scrolledRef.current || !gridRef.current) return
    scrolledRef.current = true
    const gridTop = gridRef.current.getBoundingClientRect().top + window.scrollY
    const headerH = headerRef.current?.offsetHeight ?? 0
    window.scrollTo({ top: Math.max(0, gridTop + (restoreViewMin ?? 0) - headerH - VIEW_TOP_GAP_PX) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])

  /** Minute (since 5:00) at the top of the view, the inverse of the scroll above. */
  function currentViewMin(): number {
    if (!gridRef.current) return 0
    const headerH = headerRef.current?.offsetHeight ?? 0
    return Math.max(0, headerH + VIEW_TOP_GAP_PX - gridRef.current.getBoundingClientRect().top)
  }

  if (!loaded) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  const ideal = resolveIdeal(date, day ?? undefined, patterns)
  const actual = day?.actual ?? []

  function go(delta: number) {
    setSlide(delta > 0 ? 'left' : 'right')
    onChangeDate(addDays(date, delta))
  }

  function onHeaderTouchStart(e: TouchEvent) {
    const t = e.touches[0]
    swipeStart.current = { x: t.clientX, y: t.clientY }
  }
  function onHeaderTouchEnd(e: TouchEvent) {
    const s = swipeStart.current
    swipeStart.current = null
    const t = e.changedTouches[0]
    if (!s || !t) return
    const dir = swipeDirection(t.clientX - s.x, t.clientY - s.y)
    if (dir !== 0) go(dir)
  }

  async function run(action: () => Promise<void>) {
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました')
    }
  }

  function addFromButton() {
    const start = isToday ? snapStart(minutesIntoScheduleDay(new Date())) : (9 - DAY_START_HOUR) * 60
    setSheet({ kind: 'new', item: newActual(start) })
  }

  // Shared by the heading row and the grid so their widths always match.
  const columns: TimeGridColumn[] = [
    {
      key: 'ideal',
      label: '理想',
      items: ideal.items,
      weight: IDEAL_WEIGHT,
      onTapEmpty: null,
      onTapItem: (item) => setSheet({ kind: 'view', item }),
      onMove: null,
      emptyHint: patterns.length === 0 ? '「パターン」から理想を作れます' : undefined,
    },
    {
      key: 'actual',
      label: '実績',
      items: actual,
      weight: ACTUAL_WEIGHT,
      disabled: isFuture,
      onTapEmpty: isFuture ? null : (startMin) => setSheet({ kind: 'new', item: newActual(startMin) }),
      onTapItem: (item) => {
        if (!isFuture) setSheet({ kind: 'edit', item: item as ActualItem })
      },
      onMove: isFuture
        ? null
        : (item, startMin) =>
            void run(() =>
              saveActualItem(
                date,
                { ...(item as ActualItem), startMin, endMin: startMin + item.endMin - item.startMin },
                today,
              ),
            ),
      emptyHint: isFuture ? '未来の日は入力できません' : '空いている時間をタップして追加',
    },
  ]

  return (
    <div className="pb-24">
      <div ref={headerRef} className="sticky top-0 z-40 space-y-1 border-b border-neutral-200 bg-white px-4 pb-2 pt-3 dark:border-neutral-800 dark:bg-neutral-950">
        <header className="flex items-center justify-between">
          <button type="button" onClick={onBack} className="-m-2 p-2 text-sm underline">
            戻る
          </button>
          <h1 className="text-base font-medium">スケジュール</h1>
          <button type="button" onClick={() => onOpenPatterns(currentViewMin())} className="-m-2 p-2 text-sm underline">
            パターン
          </button>
        </header>

        {/* Swipe target: only this row changes the day (review: swiping on
            the grid fights with scroll and drag). */}
        <div
          className="flex items-center justify-between py-1"
          onTouchStart={onHeaderTouchStart}
          onTouchEnd={onHeaderTouchEnd}
        >
          <button type="button" onClick={() => go(-1)} aria-label="前の日" className="-m-2 p-3">
            ←
          </button>
          <div className="flex items-center gap-2">
            <span className="text-lg font-medium">{formatDateLabel(date)}</span>
            {!isToday && (
              <button
                type="button"
                onClick={() => {
                  setSlide(date < today ? 'left' : 'right')
                  onChangeDate(today)
                }}
                className="rounded border border-neutral-300 px-2 py-0.5 text-xs dark:border-neutral-700"
              >
                今日
              </button>
            )}
          </div>
          <button type="button" onClick={() => go(1)} aria-label="次の日" className="-m-2 p-3">
            →
          </button>
        </div>
        {now.getHours() < DAY_START_HOUR && (
          <p className="text-center text-[11px] text-neutral-400">スケジュールは5:00で日付が変わります</p>
        )}

        <button type="button" onClick={() => setPickerOpen(true)} className="-mx-2 px-2 py-1 text-sm">
          理想: <span className="font-medium">{ideal.patternName ?? 'なし'}</span> ›
        </button>

        {/* -mx-2: match the grid's px-2 (this header uses px-4). */}
        <div className="-mx-2">
          <TimeGridHeader columns={columns} />
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>

      <div
        ref={gridRef}
        key={date}
        className={`px-2 pt-3 ${slide === 'left' ? 'animate-slide-from-right' : slide === 'right' ? 'animate-slide-from-left' : ''}`}
      >
        <TimeGrid
          nowMin={isToday ? minutesIntoScheduleDay(now) : null}
          columns={columns}
        />
      </div>

      {!isFuture && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-4 pt-2"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            onClick={addFromButton}
            className="w-full rounded bg-neutral-900 py-3 text-white shadow-lg dark:bg-white dark:text-neutral-900"
          >
            ＋ 実績を追加
          </button>
        </div>
      )}

      <ScheduleItemSheet
        target={sheet}
        candidates={ideal.items}
        onClose={() => setSheet(null)}
        onSave={(item) => {
          setSheet(null)
          void run(() => saveActualItem(date, item, today))
        }}
        onDelete={(id) => {
          setSheet(null)
          void run(() => deleteActualItem(date, id, today))
        }}
      />

      <PatternPickerSheet
        open={pickerOpen}
        patterns={patterns}
        currentPatternId={ideal.patternId}
        canRevert={date >= today && ideal.source === 'snapshot'}
        onClose={() => setPickerOpen(false)}
        onPick={(id) => {
          setPickerOpen(false)
          void run(() => switchDayPattern(date, id))
        }}
        onRevert={() => {
          setPickerOpen(false)
          void run(() => revertDayToAuto(date, today))
        }}
      />
    </div>
  )
}
