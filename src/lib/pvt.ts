import type {
  PvtInputType,
  PvtPromptDismissed,
  PvtProtocol,
  PvtSessionRecord,
  PvtSlot,
  PvtSummary,
  PvtTrial,
  StoryTimeSlot,
} from '@/db/types'
import { toDateStr } from './date'

// 反応時間テスト PVT-B (spec ◎反応時間テスト, ◎PvtSessionRecord, 更新履歴
// 2026-12-16). Everything here is pure so the scoring (which the external
// weekly analysis re-implements) and the test's state machine are unit-tested.

/** The protocol a test runs with: always carries its count. */
export type PvtRunProtocol = PvtProtocol & { maxStimuli: number }

export const PVT_MAX_STIMULI_DEFAULT = 10
export const PVT_MAX_STIMULI_MIN = 5
export const PVT_MAX_STIMULI_MAX = 30
/** The choices on the settings page (2026-12-16). */
export const PVT_MAX_STIMULI_OPTIONS = [5, 10, 15, 20, 25, 30] as const

/** A stored/imported count as a whole number in 5-30; anything else is 10. */
export function pvtMaxStimuliOf(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return PVT_MAX_STIMULI_DEFAULT
  return Math.min(PVT_MAX_STIMULI_MAX, Math.max(PVT_MAX_STIMULI_MIN, Math.round(v)))
}

export const PVT_PROTOCOL: PvtRunProtocol = {
  name: 'PVT-B',
  durationSec: 180,
  feedbackMs: 1000,
  waitMinMs: 0,
  waitMaxMs: 3000,
  falseStartWaitMinMs: 1000,
  falseStartWaitMaxMs: 4000,
  lapseThresholdMs: 355,
  falseStartThresholdMs: 100,
  timeoutMs: 30000,
  scoringVersion: 1,
  maxStimuli: PVT_MAX_STIMULI_DEFAULT,
}

/** The protocol for a test of `maxStimuli` stimuli. */
export function pvtProtocolFor(maxStimuli: number): PvtRunProtocol {
  return { ...PVT_PROTOCOL, maxStimuli: pvtMaxStimuliOf(maxStimuli) }
}

// 「早すぎ」 stays up this long (or until the next stimulus).
export const FALSE_START_NOTICE_MS = 500
// After 続ける, presses are ignored this long (the hand is still moving).
export const RESUME_IGNORE_MS = 500
export const PVT_PROMPT_GAP_MS = 3 * 60 * 60 * 1000
export const PVT_PRACTICE_COUNT = 3
export const PVT_COMPARE_COUNT = 9

export const PVT_SLOTS: readonly { value: PvtSlot; label: string }[] = [
  { value: 'wake', label: '起床後' },
  { value: 'midday', label: '午後一' },
  { value: 'evening', label: '夕方以降' },
]

export function pvtSlotLabel(slot: PvtSlot | null): string {
  return PVT_SLOTS.find((s) => s.value === slot)?.label ?? '回なし'
}

export function isPvtSlot(v: unknown): v is PvtSlot {
  return PVT_SLOTS.some((s) => s.value === v)
}

/** 回 by the clock: 5:00-11:59 / 12:00-17:59 / 18:00-23:59; 0:00-4:59 none. */
export function pvtSlotOf(at: Date): PvtSlot | null {
  const h = at.getHours()
  if (h < 5) return null
  if (h < 12) return 'wake'
  if (h < 18) return 'midday'
  return 'evening'
}

/** Story diary's time slot for the same clock (0:00-4:59 counts as 夕方以降). */
export function pvtTimeSlotOf(at: Date): StoryTimeSlot {
  const h = at.getHours()
  if (h < 5) return 'evening'
  if (h < 9) return 'morning'
  if (h < 12) return 'forenoon'
  if (h < 17) return 'afternoon'
  return 'evening'
}

// --- scoring (scoringVersion 1) ----------------------------------------------

function mean(xs: number[]): number | null {
  return xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length
}

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** 10% of n rounded half up, at least 1. Integer math (no float rounding). */
export function tenPercentCount(n: number): number {
  return Math.max(1, Math.floor((n + 5) / 10))
}

/** Valid responses: 'response' (always >= 100 ms) and 'timeout' (30000 ms). */
export function validRts(trials: readonly PvtTrial[]): number[] {
  return trials
    .filter((t) => (t.type === 'response' || t.type === 'timeout') && typeof t.rtMs === 'number')
    .map((t) => t.rtMs as number)
}

export function summarizeTrials(trials: readonly PvtTrial[], protocol: PvtProtocol = PVT_PROTOCOL): PvtSummary {
  const rts = validRts(trials)
  const falseStarts = trials.filter((t) => t.type === 'falseStart').length
  const nStimuli = rts.length
  const lapses355 = rts.filter((r) => r >= protocol.lapseThresholdMs).length
  const lapses500 = rts.filter((r) => r >= 500).length
  const speeds = rts.map((r) => 1000 / r)
  const k = tenPercentCount(rts.length)
  const denom = nStimuli + falseStarts
  return {
    nStimuli,
    nValid: rts.length,
    falseStarts,
    lapses355,
    lapses500,
    medianRtMs: median(rts),
    meanRtMs: mean(rts),
    meanSpeed: mean(speeds),
    slowest10Speed: rts.length === 0 ? null : mean([...speeds].sort((a, b) => a - b).slice(0, k)),
    fastest10RtMs: rts.length === 0 ? null : mean([...rts].sort((a, b) => a - b).slice(0, k)),
    score: denom === 0 ? null : 1 - (lapses355 + falseStarts) / denom,
  }
}

/** The input used most for responses (first seen wins a tie), else `fallback`. */
export function dominantInput(trials: readonly PvtTrial[], fallback: PvtInputType): PvtInputType {
  const counts = new Map<PvtInputType, number>()
  for (const t of trials) if (t.input) counts.set(t.input, (counts.get(t.input) ?? 0) + 1)
  let best: PvtInputType = fallback
  let bestN = 0
  for (const [k, n] of counts) {
    if (n > bestN) {
      best = k
      bestN = n
    }
  }
  return best
}

// --- the test's state machine --------------------------------------------------
// All times are performance-clock ms (rAF / event timestamps). The component
// feeds frames and presses in; it owns no timing logic of its own.

export type PvtPhase =
  | { kind: 'wait'; stimulusAt: number }
  | { kind: 'stimulus'; shownAt: number }
  | { kind: 'feedback'; until: number; rtMs: number | null }
  | { kind: 'paused'; at: number }
  | { kind: 'done'; at: number }

export interface PvtEngine {
  protocol: PvtRunProtocol
  startAt: number
  phase: PvtPhase
  trials: PvtTrial[]
  falseStartUntil: number
  /** Time spent paused (not counted toward the 3-minute limit). */
  pausedMs: number
  /** Presses before this are ignored (just after 続ける). */
  ignoreUntil: number
}

export type PvtEvent = 'stimulus' | 'response' | 'falseStart' | 'timeout' | 'done' | null

type Rand = () => number

function uniform(rand: Rand, min: number, max: number): number {
  return min + rand() * (max - min)
}

export function startEngine(now: number, rand: Rand, p: PvtRunProtocol): PvtEngine {
  return {
    protocol: p,
    startAt: now,
    phase: { kind: 'wait', stimulusAt: now + uniform(rand, p.falseStartWaitMinMs, p.falseStartWaitMaxMs) },
    trials: [],
    falseStartUntil: -Infinity,
    pausedMs: 0,
    ignoreUntil: -Infinity,
  }
}

/** Stimuli shown so far: responses and timeouts (false starts don't count). */
export function stimuliCount(e: Pick<PvtEngine, 'trials'>): number {
  return validRts(e.trials).length
}

/** The count is reached: the last result is (or was) on screen. */
export function isLastStimulusDone(e: PvtEngine): boolean {
  return stimuliCount(e) >= e.protocol.maxStimuli
}

function ended(e: PvtEngine, now: number): boolean {
  return isLastStimulusDone(e) || now - e.startAt - e.pausedMs >= e.protocol.durationSec * 1000
}

/** One animation frame at `ts`. A stimulus due by now is shown at `ts`. Nothing while paused. */
export function engineFrame(e: PvtEngine, ts: number, rand: Rand): { engine: PvtEngine; event: PvtEvent } {
  const p = e.protocol
  const ph = e.phase
  if (ph.kind === 'wait') {
    if (ended(e, ts)) return { engine: { ...e, phase: { kind: 'done', at: ts } }, event: 'done' }
    if (ts >= ph.stimulusAt) return { engine: { ...e, phase: { kind: 'stimulus', shownAt: ts } }, event: 'stimulus' }
    return { engine: e, event: null }
  }
  if (ph.kind === 'stimulus') {
    if (ts - ph.shownAt < p.timeoutMs) return { engine: e, event: null }
    const timedOutAt = ph.shownAt + p.timeoutMs
    const trial: PvtTrial = {
      type: 'timeout',
      stimulusAtMs: ph.shownAt - e.startAt,
      rtMs: p.timeoutMs,
      respondedAtMs: null,
      input: null,
    }
    return {
      engine: { ...e, trials: [...e.trials, trial], phase: { kind: 'feedback', until: timedOutAt + p.feedbackMs, rtMs: null } },
      event: 'timeout',
    }
  }
  if (ph.kind === 'feedback') {
    if (ts < ph.until) return { engine: e, event: null }
    if (ended(e, ts)) return { engine: { ...e, phase: { kind: 'done', at: ts } }, event: 'done' }
    return {
      engine: { ...e, phase: { kind: 'wait', stimulusAt: ph.until + uniform(rand, p.waitMinMs, p.waitMaxMs) } },
      event: null,
    }
  }
  return { engine: e, event: null }
}

/** A press at `t`. Ignored during the feedback, while paused, just after resuming and after the end. */
export function enginePress(
  e: PvtEngine,
  t: number,
  input: PvtInputType,
  rand: Rand,
): { engine: PvtEngine; event: PvtEvent } {
  const p = e.protocol
  const ph = e.phase
  if (t < e.ignoreUntil) return { engine: e, event: null }
  const restartWait = (trial: PvtTrial): { engine: PvtEngine; event: PvtEvent } => ({
    engine: {
      ...e,
      trials: [...e.trials, trial],
      phase: { kind: 'wait', stimulusAt: t + uniform(rand, p.falseStartWaitMinMs, p.falseStartWaitMaxMs) },
      falseStartUntil: t + FALSE_START_NOTICE_MS,
    },
    event: 'falseStart',
  })
  if (ph.kind === 'wait') {
    return restartWait({ type: 'falseStart', stimulusAtMs: null, rtMs: null, respondedAtMs: t - e.startAt, input })
  }
  if (ph.kind === 'stimulus') {
    const rt = t - ph.shownAt
    const base = { stimulusAtMs: ph.shownAt - e.startAt, rtMs: rt, respondedAtMs: t - e.startAt, input }
    if (rt < p.falseStartThresholdMs) return restartWait({ type: 'falseStart', ...base })
    return {
      engine: { ...e, trials: [...e.trials, { type: 'response', ...base }], phase: { kind: 'feedback', until: t + p.feedbackMs, rtMs: rt } },
      event: 'response',
    }
  }
  return { engine: e, event: null }
}

/** Whether 中断 can pause now (not before the start, not on the last result, not after the end). */
export function canPause(e: PvtEngine): boolean {
  if (e.phase.kind === 'paused' || e.phase.kind === 'done') return false
  return !isLastStimulusDone(e)
}

/**
 * 中断: stop at `now`. A shown stimulus and the rest of a wait are dropped
 * (nothing is recorded), and so is a 「早すぎ」 notice.
 */
export function enginePause(e: PvtEngine, now: number): PvtEngine {
  if (!canPause(e)) return e
  return { ...e, phase: { kind: 'paused', at: now }, falseStartUntil: -Infinity }
}

/** 続ける: presses are ignored for 0.5 s, then a 1-4 s wait. The pause is left out of the time limit. */
export function engineResume(e: PvtEngine, now: number, rand: Rand): PvtEngine {
  if (e.phase.kind !== 'paused') return e
  const p = e.protocol
  const ignoreUntil = now + RESUME_IGNORE_MS
  return {
    ...e,
    pausedMs: e.pausedMs + Math.max(0, now - e.phase.at),
    ignoreUntil,
    phase: { kind: 'wait', stimulusAt: ignoreUntil + uniform(rand, p.falseStartWaitMinMs, p.falseStartWaitMaxMs) },
  }
}

// --- practice, comparison, prompt -------------------------------------------------

type SessionLike = Pick<PvtSessionRecord, 'status' | 'excluded'>

/** Practice while fewer than 3 completed, non-excluded sessions exist. */
export function isPracticeNext(existing: readonly SessionLike[]): boolean {
  return existing.filter((s) => s.status === 'completed' && !s.excluded).length < PVT_PRACTICE_COUNT
}

export interface PvtCompareValue {
  mine: number
  usual: number
}

export type PvtComparison =
  | { kind: 'diff'; median: PvtCompareValue; mean: PvtCompareValue; score: PvtCompareValue }
  | { kind: 'need'; remaining: number }
  | null

type Comparable = Pick<PvtSessionRecord, 'id' | 'startedAt' | 'device' | 'summary'>

function hasAll(s: Pick<PvtSessionRecord, 'summary'>): boolean {
  return s.summary.medianRtMs !== null && s.summary.meanRtMs !== null && s.summary.score !== null
}

/**
 * The median, mean and score against the median of each over the previous 9
 * comparable sessions (same input type, completed, not practice, not
 * excluded, all three values present). The count setting doesn't matter.
 */
export function compareToRecent(current: Comparable, sessions: readonly PvtSessionRecord[]): PvtComparison {
  if (!hasAll(current)) return null
  const t = Date.parse(current.startedAt)
  const prev = sessions
    .filter(
      (s) =>
        s.id !== current.id &&
        s.status === 'completed' &&
        !s.isPractice &&
        !s.excluded &&
        s.device.inputType === current.device.inputType &&
        hasAll(s) &&
        Date.parse(s.startedAt) < t,
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, PVT_COMPARE_COUNT)
  if (prev.length < PVT_COMPARE_COUNT) return { kind: 'need', remaining: PVT_COMPARE_COUNT - prev.length }
  const of = (k: 'medianRtMs' | 'meanRtMs' | 'score'): PvtCompareValue => ({
    mine: current.summary[k] as number,
    usual: median(prev.map((s) => s.summary[k] as number)) as number,
  })
  return { kind: 'diff', median: of('medianRtMs'), mean: of('meanRtMs'), score: of('score') }
}

function msText(v: number): string {
  return Math.round(v).toLocaleString('en-US')
}

function msLine(label: string, v: PvtCompareValue): string {
  const d = Math.round(v.mine) - Math.round(v.usual)
  const diff = d === 0 ? '同じ' : `${msText(Math.abs(d))}ms${d > 0 ? '遅め' : '速め'}`
  return `${label} ${msText(v.mine)}ms（いつも${msText(v.usual)}）${diff}`
}

function scoreLine(v: PvtCompareValue): string {
  const mine = Math.round(v.mine * 100)
  const usual = Math.round(v.usual * 100)
  const d = mine - usual
  const diff = d === 0 ? '同じ' : `${(Math.abs(d) / 100).toFixed(2)}${d > 0 ? '高め' : '低め'}`
  return `スコア ${(mine / 100).toFixed(2)}（いつも${(usual / 100).toFixed(2)}）${diff}`
}

/**
 * Lines under 「いつもと比べて（直近9回）」, or the one 「あと N 回」 line.
 * `timeouts`: 30-second no-responses in this session (they lift the mean).
 */
export function comparisonLines(c: PvtComparison, timeouts = 0): string[] | null {
  if (c === null) return null
  if (c.kind === 'need') return [`比較はあと ${c.remaining} 回で表示されます`]
  const note = timeouts > 0 ? `（反応なし${timeouts}回を含む）` : ''
  return [msLine('中央値', c.median), msLine('平均', c.mean) + note, scoreLine(c.score)]
}

export interface PromptInput {
  now: Date
  enabled: boolean
  touch: boolean
  // Sessions of today and yesterday are enough (the 3-hour gap).
  sessions: readonly Pick<PvtSessionRecord, 'date' | 'slot' | 'status' | 'startedAt'>[]
  dismissed: PvtPromptDismissed | undefined
}

/** The 回 to prompt for now, or null. Gates on paused/receiving are the caller's. */
export function pvtPromptSlot({ now, enabled, touch, sessions, dismissed }: PromptInput): PvtSlot | null {
  if (!enabled || !touch) return null
  const slot = pvtSlotOf(now)
  if (slot === null) return null
  const today = toDateStr(now)
  if (sessions.some((s) => s.date === today && s.slot === slot && s.status === 'completed')) return null
  const last = Math.max(-Infinity, ...sessions.map((s) => Date.parse(s.startedAt)).filter((n) => !Number.isNaN(n)))
  if (now.getTime() - last < PVT_PROMPT_GAP_MS) return null
  if (dismissed && dismissed.date === today && (dismissed.allDay || dismissed.slots.includes(slot))) return null
  return slot
}

/** The dismissal after closing the prompt for `slot` (allDay: 今日はもう出さない). */
export function nextDismissed(
  prev: PvtPromptDismissed | undefined,
  today: string,
  slot: PvtSlot,
  allDay: boolean,
): PvtPromptDismissed {
  const kept = prev && prev.date === today ? prev : { date: today, slots: [], allDay: false }
  return {
    date: today,
    slots: kept.slots.includes(slot) ? kept.slots : [...kept.slots, slot],
    allDay: kept.allDay || allDay,
  }
}
