// 理想と現状のスケジュール (2026-11-17): pure helpers shared by the DB layer,
// the import validator and the UI. No Dexie / DOM access here so everything
// is unit-testable.
import { addDays, toDateStr } from '@/lib/date'
import type {
  ActualItem,
  ScheduleDayRecord,
  ScheduleItem,
  ScheduleMarker,
  SchedulePatternRecord,
} from '@/db/types'

/** Minutes in one schedule day (5:00 -> next 5:00). Also the endMin cap. */
export const DAY_MINUTES = 1440
export const SLOT_MINUTES = 30
export const DAY_START_HOUR = 5
/** Freezing never walks back past this date (guards against bogus imports). */
export const EARLIEST_FREEZE_DATE = '2020-01-01'
export const SCHEDULE_MARKERS: readonly ScheduleMarker[] = ['blue', 'red', 'yellow']
export const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'] as const

// --- day / time --------------------------------------------------------------

/**
 * The schedule day a wall-clock moment belongs to. Decided from the local
 * clock hour (not "now minus 5h"), so DST jumps can't shift the boundary.
 */
export function scheduleDateOf(now: Date): string {
  const d = toDateStr(now)
  return now.getHours() < DAY_START_HOUR ? addDays(d, -1) : d
}

export function scheduleToday(): string {
  return scheduleDateOf(new Date())
}

/** Minutes since 5:00 of the schedule day containing `now` (0..1439). */
export function minutesIntoScheduleDay(now: Date): number {
  return ((now.getHours() - DAY_START_HOUR + 24) % 24) * 60 + now.getMinutes()
}

/** 0 = Sunday. Built from local Y/M/D so it never shifts via UTC parsing. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

export function isRealDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

/** "9:00", "23:30", "翌1:00", "翌5:00" */
export function formatMin(min: number): string {
  const h = DAY_START_HOUR + Math.floor(min / 60)
  const mm = String(min % 60).padStart(2, '0')
  return h >= 24 ? `翌${h - 24}:${mm}` : `${h}:${mm}`
}

export function formatRange(startMin: number, endMin: number): string {
  return `${formatMin(startMin)}–${formatMin(endMin)}`
}

export function formatDateLabel(date: string): string {
  const [, m, d] = date.split('-').map(Number)
  return `${m}/${d}(${WEEKDAY_LABELS[weekdayOf(date)]})`
}

/** Floor to the 30-minute slot and keep it a valid start (0..1410). */
export function snapStart(min: number): number {
  const snapped = Math.floor(min / SLOT_MINUTES) * SLOT_MINUTES
  return Math.min(DAY_MINUTES - SLOT_MINUTES, Math.max(0, snapped))
}

/** Round a drag offset to whole slots. */
export function snapDelta(min: number): number {
  return Math.round(min / SLOT_MINUTES) * SLOT_MINUTES
}

/** End for a new item: start + duration, capped at next 5:00. */
export function endFor(startMin: number, duration: number): number {
  return Math.min(DAY_MINUTES, startMin + Math.max(SLOT_MINUTES, duration))
}

/** Start after moving by delta, keeping the duration inside the day. */
export function clampMovedStart(startMin: number, endMin: number, delta: number): number {
  const duration = endMin - startMin
  return Math.min(DAY_MINUTES - duration, Math.max(0, startMin + delta))
}

export function startOptions(): number[] {
  return Array.from({ length: DAY_MINUTES / SLOT_MINUTES }, (_, i) => i * SLOT_MINUTES)
}

export function endOptions(startMin: number): number[] {
  const out: number[] = []
  for (let m = startMin + SLOT_MINUTES; m <= DAY_MINUTES; m += SLOT_MINUTES) out.push(m)
  return out
}

// --- validation --------------------------------------------------------------

export function isValidRange(startMin: unknown, endMin: unknown): boolean {
  return (
    typeof startMin === 'number' &&
    typeof endMin === 'number' &&
    Number.isInteger(startMin) &&
    Number.isInteger(endMin) &&
    startMin % SLOT_MINUTES === 0 &&
    endMin % SLOT_MINUTES === 0 &&
    startMin >= 0 &&
    endMin <= DAY_MINUTES &&
    startMin < endMin
  )
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Returns a clean item, or null when it can't be kept (bad id/title/time). */
export function sanitizeScheduleItem(raw: unknown): ScheduleItem | null {
  if (!isPlainObject(raw)) return null
  if (typeof raw.id !== 'string' || raw.id === '') return null
  if (typeof raw.title !== 'string' || raw.title.trim() === '') return null
  if (!isValidRange(raw.startMin, raw.endMin)) return null
  const memo = typeof raw.memo === 'string' && raw.memo.trim() !== '' ? raw.memo : null
  const marker = SCHEDULE_MARKERS.includes(raw.marker as ScheduleMarker) ? (raw.marker as ScheduleMarker) : null
  return {
    id: raw.id,
    title: raw.title.trim(),
    startMin: raw.startMin as number,
    endMin: raw.endMin as number,
    memo,
    marker,
    centerPin: raw.centerPin === true,
  }
}

export function sanitizeActualItem(raw: unknown): ActualItem | null {
  const base = sanitizeScheduleItem(raw)
  if (!base) return null
  const idealItemId = (raw as Record<string, unknown>).idealItemId
  return { ...base, idealItemId: typeof idealItemId === 'string' && idealItemId !== '' ? idealItemId : null }
}

export function normalizeWeekdays(v: unknown): number[] {
  if (!Array.isArray(v)) return []
  const set = new Set<number>()
  for (const x of v) if (Number.isInteger(x) && x >= 0 && x <= 6) set.add(x)
  return [...set].sort((a, b) => a - b)
}

/**
 * Enforce "a weekday belongs to at most one pattern". Patterns earlier in the
 * array win; later duplicates lose that weekday. Returns the weekdays removed.
 */
export function dedupeWeekdays(patterns: SchedulePatternRecord[]): {
  patterns: SchedulePatternRecord[]
  removed: number
} {
  const taken = new Set<number>()
  let removed = 0
  const out = patterns.map((p) => {
    const keep = p.weekdays.filter((w) => {
      if (taken.has(w)) {
        removed++
        return false
      }
      taken.add(w)
      return true
    })
    return keep.length === p.weekdays.length ? p : { ...p, weekdays: keep }
  })
  return { patterns: out, removed }
}

// --- resolving the ideal of a day ---------------------------------------------

function patternOrder(a: SchedulePatternRecord, b: SchedulePatternRecord): number {
  return a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

export function sortPatterns(patterns: SchedulePatternRecord[]): SchedulePatternRecord[] {
  return [...patterns].sort(patternOrder)
}

/** The pattern auto-applied to a date by weekday (deterministic on overlap). */
export function patternForDate(date: string, patterns: SchedulePatternRecord[]): SchedulePatternRecord | null {
  const wd = weekdayOf(date)
  const candidates = patterns.filter((p) => p.weekdays.includes(wd) && p.createdDate <= date)
  return candidates.length === 0 ? null : candidates.sort(patternOrder)[0]
}

export interface ResolvedIdeal {
  items: ScheduleItem[]
  patternId: string | null
  patternName: string | null
  source: 'snapshot' | 'weekday' | 'none'
}

export function resolveIdeal(
  date: string,
  day: ScheduleDayRecord | undefined,
  patterns: SchedulePatternRecord[],
): ResolvedIdeal {
  if (day && day.idealSnapshot !== null) {
    return { items: day.idealSnapshot, patternId: day.patternId, patternName: day.patternName, source: 'snapshot' }
  }
  const p = patternForDate(date, patterns)
  if (p) return { items: p.items, patternId: p.id, patternName: p.name, source: 'weekday' }
  return { items: [], patternId: null, patternName: null, source: 'none' }
}

function cloneItems<T extends ScheduleItem>(items: T[]): T[] {
  return items.map((i) => ({ ...i }))
}

/**
 * Rows to write so every day up to `lastDate` (inclusive) keeps the ideal it
 * has right now. Days already frozen are left alone, which makes this
 * idempotent. The walk starts at the earliest pattern creation / existing
 * day (never before EARLIEST_FREEZE_DATE).
 *
 * onlyExisting: freeze just the rows passed in (used for imported files,
 * where creating rows for every day would be surprising with range filters).
 */
export function computeFreezes(
  days: ScheduleDayRecord[],
  patterns: SchedulePatternRecord[],
  lastDate: string,
  nowIso: string,
  opts: { onlyExisting?: boolean } = {},
): ScheduleDayRecord[] {
  const byDate = new Map(days.map((d) => [d.date, d]))
  const out: ScheduleDayRecord[] = []

  const freezeOne = (date: string) => {
    const existing = byDate.get(date)
    if (existing && existing.idealSnapshot !== null) return
    const r = resolveIdeal(date, existing, patterns)
    out.push({
      date,
      patternId: r.patternId,
      patternName: r.patternName,
      idealSnapshot: cloneItems(r.items),
      actual: existing?.actual ?? [],
      updatedAt: nowIso,
    })
  }

  if (opts.onlyExisting) {
    for (const d of days) if (d.date <= lastDate && d.date >= EARLIEST_FREEZE_DATE) freezeOne(d.date)
    return out
  }

  let start: string | null = null
  for (const p of patterns) if (start === null || p.createdDate < start) start = p.createdDate
  for (const d of days) if (start === null || d.date < start) start = d.date
  if (start === null) return out
  if (start < EARLIEST_FREEZE_DATE) start = EARLIEST_FREEZE_DATE

  for (let date = start; date <= lastDate; date = addDays(date, 1)) freezeOne(date)
  return out
}

// --- overlap layout ------------------------------------------------------------

export interface LaneInfo {
  lane: number
  lanes: number
}

/**
 * iOS-calendar style side-by-side layout. Items are half-open [start, end),
 * so back-to-back items don't overlap. Transitively overlapping items form a
 * cluster; within it items take the first free lane (sorted by start, then
 * longer first) and the cluster's width is split evenly by its lane count.
 */
export function layoutLanes(items: Pick<ScheduleItem, 'id' | 'startMin' | 'endMin'>[]): Map<string, LaneInfo> {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin)
  const result = new Map<string, LaneInfo>()
  let cluster: { id: string; lane: number }[] = []
  let laneEnds: number[] = []
  let clusterEnd = -1

  const flush = () => {
    for (const c of cluster) result.set(c.id, { lane: c.lane, lanes: laneEnds.length })
    cluster = []
    laneEnds = []
  }

  for (const it of sorted) {
    if (it.startMin >= clusterEnd) {
      flush()
      clusterEnd = -1
    }
    let lane = laneEnds.findIndex((end) => end <= it.startMin)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(it.endMin)
    } else {
      laneEnds[lane] = it.endMin
    }
    cluster.push({ id: it.id, lane })
    clusterEnd = Math.max(clusterEnd, it.endMin)
  }
  flush()
  return result
}

// --- block content (2026-12-24) -------------------------------------------------

/**
 * How a block fits its memo. 'height': as many lines as fit (pattern view).
 * 'dayView': only from DAY_VIEW_MEMO_MIN minutes, up to 3 lines (unchanged).
 */
export type MemoFit = 'height' | 'dayView'
export type MemoMark = 'icon' | 'corner' | null

/** Must match ScheduleBlock: py-0.5 (2px top + 2px bottom), leading-4 (16px). */
const BLOCK_PADDING_PX = 4
const LINE_PX = 16
const MAX_MEMO_LINES = 3
/** Shortest block (minutes) that shows the time line. */
export const SHOW_TIME_MIN = 45
/** Shortest block (minutes) that shows the memo in the day view. */
export const DAY_VIEW_MEMO_MIN = 75

export interface BlockContent {
  showTime: boolean
  /** 0..3 memo lines to show. */
  memoLines: 0 | 1 | 2 | 3
  /** Mark for a memo that exists but can't be shown: 📝 / corner triangle. */
  memoMark: MemoMark
}

/**
 * What a block of `durationMin` shows (1px = 1 minute; the block is drawn
 * 1px shorter as a gap). Independent of drag state so the memo mark never
 * flickers when a block is picked up.
 */
export function blockContent(durationMin: number, compact: boolean, hasMemo: boolean, fit: MemoFit): BlockContent {
  const showTime = !compact && durationMin >= SHOW_TIME_MIN
  let memoLines: BlockContent['memoLines'] = 0
  if (hasMemo && showTime) {
    const fitLines = Math.max(0, Math.floor((durationMin - 1 - BLOCK_PADDING_PX - 2 * LINE_PX) / LINE_PX))
    const lines = fit === 'height' || durationMin >= DAY_VIEW_MEMO_MIN ? Math.min(MAX_MEMO_LINES, fitLines) : 0
    memoLines = lines as BlockContent['memoLines']
  }
  const memoMark: MemoMark = hasMemo && memoLines === 0 ? (compact ? 'corner' : 'icon') : null
  return { showTime, memoLines, memoMark }
}

// --- gesture state machine ----------------------------------------------------

export const LONG_PRESS_MS = 500
export const MOVE_TOLERANCE_PX = 8

export type GestureState =
  | { kind: 'idle' }
  | { kind: 'pressing'; x0: number; y0: number; itemId: string | null }
  | { kind: 'dragging'; y0: number; dy: number; itemId: string }

export type GestureEvent =
  | { type: 'down'; x: number; y: number; itemId: string | null }
  | { type: 'move'; x: number; y: number }
  | { type: 'timer' }
  | { type: 'up' }
  | { type: 'cancel' }

export type GestureEffect =
  | { type: 'none' }
  | { type: 'tap'; itemId: string | null }
  | { type: 'dragStart'; itemId: string }
  | { type: 'dragMove'; itemId: string; dy: number }
  | { type: 'drop'; itemId: string; dy: number }
  | { type: 'abort' }

const NONE: GestureEffect = { type: 'none' }

/**
 * Tap = press and release without moving. Long press on an item (when
 * canDrag) starts a drag; on empty space it counts as a tap. Moving more than
 * the tolerance before the timer fires means the user is scrolling, so the
 * gesture is dropped and the browser keeps the scroll.
 */
export function gestureReducer(
  state: GestureState,
  event: GestureEvent,
  canDrag: boolean,
): [GestureState, GestureEffect] {
  switch (event.type) {
    case 'down':
      return [{ kind: 'pressing', x0: event.x, y0: event.y, itemId: event.itemId }, NONE]
    case 'move':
      if (state.kind === 'pressing') {
        const dist = Math.hypot(event.x - state.x0, event.y - state.y0)
        return dist > MOVE_TOLERANCE_PX ? [{ kind: 'idle' }, NONE] : [state, NONE]
      }
      if (state.kind === 'dragging') {
        const dy = event.y - state.y0
        return [{ ...state, dy }, { type: 'dragMove', itemId: state.itemId, dy }]
      }
      return [state, NONE]
    case 'timer':
      if (state.kind !== 'pressing') return [state, NONE]
      if (state.itemId !== null && canDrag) {
        return [{ kind: 'dragging', y0: state.y0, dy: 0, itemId: state.itemId }, { type: 'dragStart', itemId: state.itemId }]
      }
      return [{ kind: 'idle' }, state.itemId === null ? { type: 'tap', itemId: null } : NONE]
    case 'up':
      if (state.kind === 'pressing') return [{ kind: 'idle' }, { type: 'tap', itemId: state.itemId }]
      if (state.kind === 'dragging') return [{ kind: 'idle' }, { type: 'drop', itemId: state.itemId, dy: state.dy }]
      return [state, NONE]
    case 'cancel':
      return [{ kind: 'idle' }, state.kind === 'dragging' ? { type: 'abort' } : NONE]
  }
}

/** Header swipe: mostly horizontal and long enough. Returns -1 / 1 / 0. */
export function swipeDirection(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0
  return dx < 0 ? 1 : -1
}
