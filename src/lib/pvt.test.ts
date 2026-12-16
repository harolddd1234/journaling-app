import { describe, expect, it } from 'vitest'
import type { PvtSessionRecord, PvtTrial } from '@/db/types'
import {
  compareToRecent,
  comparisonLines,
  canPause,
  enginePause,
  engineResume,
  pvtMaxStimuliOf,
  pvtProtocolFor,
  dominantInput,
  engineFrame,
  enginePress,
  isPracticeNext,
  median,
  nextDismissed,
  PVT_PROTOCOL,
  pvtPromptSlot,
  pvtSlotOf,
  pvtTimeSlotOf,
  startEngine,
  summarizeTrials,
  tenPercentCount,
  type PvtEngine,
} from './pvt'

const resp = (rt: number): PvtTrial => ({ type: 'response', stimulusAtMs: 1000, rtMs: rt, respondedAtMs: 1000 + rt, input: 'touch' })
const fs = (): PvtTrial => ({ type: 'falseStart', stimulusAtMs: null, rtMs: null, respondedAtMs: 500, input: 'touch' })
const timeout = (): PvtTrial => ({ type: 'timeout', stimulusAtMs: 1000, rtMs: 30000, respondedAtMs: null, input: null })

describe('scoring (scoringVersion 1)', () => {
  it('tenPercentCount rounds half up with integer math, at least 1', () => {
    expect([0, 1, 4, 5, 14, 15, 44, 45, 46].map(tenPercentCount)).toEqual([1, 1, 1, 1, 1, 2, 4, 5, 5])
  })

  it('median of even and odd counts', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([])).toBeNull()
  })

  it('summarizes responses, false starts and timeouts', () => {
    const early: PvtTrial = { type: 'falseStart', stimulusAtMs: 2000, rtMs: 60, respondedAtMs: 2060, input: 'touch' }
    const s = summarizeTrials([resp(200), resp(300), resp(400), resp(600), timeout(), fs(), early])
    expect(s.nStimuli).toBe(5)
    expect(s.nValid).toBe(5)
    expect(s.falseStarts).toBe(2)
    expect(s.lapses355).toBe(3) // 400, 600, 30000
    expect(s.lapses500).toBe(2)
    expect(s.medianRtMs).toBe(400)
    expect(s.meanRtMs).toBe((200 + 300 + 400 + 600 + 30000) / 5)
    expect(s.meanSpeed).toBeCloseTo((5 + 1000 / 300 + 2.5 + 1000 / 600 + 1000 / 30000) / 5)
    // k = 1 for 5 valid responses
    expect(s.slowest10Speed).toBeCloseTo(1000 / 30000)
    expect(s.fastest10RtMs).toBe(200)
    expect(s.score).toBeCloseTo(1 - (3 + 2) / (5 + 2))
  })

  it('returns nulls when nothing valid was recorded', () => {
    expect(summarizeTrials([])).toMatchObject({ nStimuli: 0, medianRtMs: null, meanSpeed: null, score: null })
    expect(summarizeTrials([fs()])).toMatchObject({ nStimuli: 0, falseStarts: 1, medianRtMs: null, score: 0 })
  })

  it('dominantInput picks the most used input, else the fallback', () => {
    const k: PvtTrial = { ...resp(250), input: 'keyboard' }
    expect(dominantInput([k, resp(200), resp(220)], 'mouse')).toBe('touch')
    expect(dominantInput([timeout()], 'mouse')).toBe('mouse')
  })
})

describe('slots', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m)
  it('maps the clock to 回 and the story time slot', () => {
    expect([at(4, 59), at(5), at(11, 59), at(12), at(17, 59), at(18), at(23, 59)].map(pvtSlotOf)).toEqual([
      null,
      'wake',
      'wake',
      'midday',
      'midday',
      'evening',
      'evening',
    ])
    expect([at(1), at(8, 59), at(9), at(12), at(17)].map(pvtTimeSlotOf)).toEqual([
      'evening',
      'morning',
      'forenoon',
      'afternoon',
      'evening',
    ])
  })
})

describe('engine', () => {
  const half = () => 0.5 // waits land mid-range
  const frame = (e: PvtEngine, ts: number) => engineFrame(e, ts, half)
  const P = PVT_PROTOCOL
  const eng = (over: Partial<PvtEngine>): PvtEngine => ({
    protocol: P,
    startAt: 0,
    phase: { kind: 'wait', stimulusAt: 0 },
    trials: [],
    falseStartUntil: -Infinity,
    pausedMs: 0,
    ignoreUntil: -Infinity,
    ...over,
  })
  // Answers `n` stimuli 300 ms after each appears, starting at `e`.
  const answer = (e0: PvtEngine, n: number, from: number): { e: PvtEngine; t: number } => {
    let e = e0
    let t = from
    for (let i = 0; i < n; i++) {
      while (e.phase.kind !== 'stimulus') {
        t += 10
        const r = frame(e, t)
        e = r.engine
        if (r.event === 'done') return { e, t }
      }
      t += 300
      e = enginePress(e, t, 'touch', half).engine
    }
    return { e, t }
  }

  it('runs wait -> stimulus -> response -> feedback -> wait', () => {
    let e = startEngine(0, half, P) // first wait 1000..4000 -> 2500
    expect(e.phase).toEqual({ kind: 'wait', stimulusAt: 2500 })
    expect(frame(e, 2400).event).toBeNull()
    let r = frame(e, 2516)
    expect(r.event).toBe('stimulus')
    e = r.engine
    expect(e.phase).toEqual({ kind: 'stimulus', shownAt: 2516 })
    r = enginePress(e, 2800, 'touch', half)
    expect(r.event).toBe('response')
    e = r.engine
    expect(e.trials[0]).toEqual({ type: 'response', stimulusAtMs: 2516, rtMs: 284, respondedAtMs: 2800, input: 'touch' })
    // presses during the feedback are ignored
    expect(enginePress(e, 3000, 'touch', half).event).toBeNull()
    r = frame(e, 3800)
    // next wait starts at the end of the feedback (3800) + 0..3000 -> 5300
    expect(r.engine.phase).toEqual({ kind: 'wait', stimulusAt: 5300 })
  })

  it('treats a press before the stimulus or within 100 ms as a false start', () => {
    let e = startEngine(0, half, P)
    let r = enginePress(e, 1000, 'touch', half)
    expect(r.event).toBe('falseStart')
    expect(r.engine.trials[0]).toEqual({ type: 'falseStart', stimulusAtMs: null, rtMs: null, respondedAtMs: 1000, input: 'touch' })
    expect(r.engine.phase).toEqual({ kind: 'wait', stimulusAt: 3500 })
    expect(r.engine.falseStartUntil).toBe(1500)
    e = frame(r.engine, 3500).engine
    r = enginePress(e, 3560, 'touch', half)
    expect(r.event).toBe('falseStart')
    expect(r.engine.trials[1]).toMatchObject({ type: 'falseStart', stimulusAtMs: 3500, rtMs: 60 })
    expect(summarizeTrials(r.engine.trials).nStimuli).toBe(0)
  })

  it('times out after 30 s as a 30000 ms valid response', () => {
    let e = frame(startEngine(0, half, P), 2500).engine
    expect(frame(e, 32499).event).toBeNull()
    const r = frame(e, 32510)
    expect(r.event).toBe('timeout')
    e = r.engine
    expect(e.trials[0]).toEqual({ type: 'timeout', stimulusAtMs: 2500, rtMs: 30000, respondedAtMs: null, input: null })
    expect(e.phase).toEqual({ kind: 'feedback', until: 33500, rtMs: null })
  })

  it('ends at 180 s, but waits for a stimulus already on screen', () => {
    // A stimulus shown just before the end is still answered.
    let e = eng({ phase: { kind: 'stimulus', shownAt: 179_900 } })
    expect(frame(e, 180_100).event).toBeNull()
    e = enginePress(e, 180_200, 'touch', half).engine
    expect(frame(e, 180_900).event).toBeNull()
    const r = frame(e, 181_200)
    expect(r.event).toBe('done')
    expect(r.engine.trials).toHaveLength(1)
    // A wait running past 180 s ends without another stimulus.
    const w = eng({ phase: { kind: 'wait', stimulusAt: 181_000 } })
    expect(frame(w, 180_000).event).toBe('done')
  })

  it('ends after the result of the last of maxStimuli stimuli (false starts not counted)', () => {
    const p5 = pvtProtocolFor(5)
    let e = startEngine(0, half, p5)
    e = enginePress(e, 500, 'touch', half).engine // false start
    let { e: e2, t } = answer(e, 4, 500)
    expect(e2.phase.kind).toBe('feedback')
    expect(canPause(e2)).toBe(true) // not the last one yet
    ;({ e: e2, t } = answer(e2, 1, t))
    expect(e2.phase).toEqual({ kind: 'feedback', until: t + 1000, rtMs: 300 })
    expect(canPause(e2)).toBe(false) // 中断 hidden on the last result
    expect(enginePause(e2, t + 10)).toBe(e2)
    expect(frame(e2, t + 999).event).toBeNull()
    const r = frame(e2, t + 1000)
    expect(r.event).toBe('done')
    expect(summarizeTrials(r.engine.trials).nStimuli).toBe(5)
    expect(summarizeTrials(r.engine.trials).falseStarts).toBe(1)
  })

  it('ends after a timeout that is the last stimulus', () => {
    let e = eng({ protocol: pvtProtocolFor(5), trials: Array.from({ length: 4 }, () => resp(300)), phase: { kind: 'stimulus', shownAt: 10_000 } })
    const r = frame(e, 40_000)
    expect(r.event).toBe('timeout')
    e = r.engine
    expect(frame(e, 40_999).event).toBeNull()
    expect(frame(e, 41_000).event).toBe('done')
  })

  it('pauses: drops the shown stimulus, ignores frames and presses, keeps the time out of the limit', () => {
    let e = frame(startEngine(0, half, P), 2500).engine
    expect(e.phase.kind).toBe('stimulus')
    e = enginePause(e, 2600)
    expect(e.phase).toEqual({ kind: 'paused', at: 2600 })
    expect(e.trials).toHaveLength(0)
    expect(frame(e, 60_000).event).toBeNull() // no timeout while paused
    expect(enginePress(e, 60_000, 'touch', half).event).toBeNull()
    e = engineResume(e, 62_600, half)
    expect(e.pausedMs).toBe(60_000)
    expect(e.ignoreUntil).toBe(63_100)
    // 0.5 s ignored, then 1..4 s -> 2.5 s
    expect(e.phase).toEqual({ kind: 'wait', stimulusAt: 65_600 })
    expect(enginePress(e, 63_000, 'touch', half).event).toBeNull()
    expect(enginePress(e, 63_200, 'touch', half).event).toBe('falseStart')
    // A second pause adds up.
    e = engineResume(enginePause(e, 70_000), 75_000, half)
    expect(e.pausedMs).toBe(65_000)
    // 180 s of active time: not over at 244 s, over at 245 s.
    expect(frame(eng({ pausedMs: 65_000, phase: { kind: 'wait', stimulusAt: 300_000 } }), 244_000).event).toBeNull()
    expect(frame(eng({ pausedMs: 65_000, phase: { kind: 'wait', stimulusAt: 300_000 } }), 245_000).event).toBe('done')
  })

  it('pausing clears the 早すぎ notice', () => {
    const r = enginePress(startEngine(0, half, P), 1000, 'touch', half)
    expect(r.engine.falseStartUntil).toBe(1500)
    expect(enginePause(r.engine, 1100).falseStartUntil).toBe(-Infinity)
  })

  it('pausing during a non-last result is allowed and the result stays recorded', () => {
    const { e, t } = answer(startEngine(0, half, P), 1, 0)
    expect(e.phase.kind).toBe('feedback')
    const paused = enginePause(e, t + 100)
    expect(paused.phase.kind).toBe('paused')
    expect(paused.trials).toHaveLength(1)
  })
})

describe('pvtMaxStimuliOf', () => {
  it('rounds and clamps to 5-30, anything else is 10', () => {
    expect(pvtMaxStimuliOf(undefined)).toBe(10)
    expect(pvtMaxStimuliOf('20')).toBe(10)
    expect(pvtMaxStimuliOf(Number.NaN)).toBe(10)
    expect(pvtMaxStimuliOf(3)).toBe(5)
    expect(pvtMaxStimuliOf(31)).toBe(30)
    expect(pvtMaxStimuliOf(12.4)).toBe(12)
    expect(pvtMaxStimuliOf(15)).toBe(15)
  })
})

function session(over: Partial<PvtSessionRecord>): PvtSessionRecord {
  return {
    id: 'x',
    date: '2026-12-16',
    startedAt: '2026-12-16T09:00:00.000+09:00',
    endedAt: '2026-12-16T09:03:00.000+09:00',
    slot: 'wake',
    timeSlot: 'forenoon',
    status: 'completed',
    abortReason: null,
    isPractice: false,
    excluded: false,
    protocol: PVT_PROTOCOL,
    device: { inputType: 'touch', coarsePointer: true, platform: '', userAgent: '', appVersion: 'dev', timingSource: 'event' },
    preSleepiness: null,
    trials: [],
    summary: summarizeTrials([resp(300)]),
    updatedAt: '',
    ...over,
  }
}

describe('practice and comparison', () => {
  it('practice until 3 completed, non-excluded sessions exist', () => {
    const done = session({})
    expect(isPracticeNext([done, done])).toBe(true)
    expect(isPracticeNext([done, done, { ...done, status: 'aborted' }, { ...done, excluded: true }])).toBe(true)
    expect(isPracticeNext([done, done, done])).toBe(false)
  })

  it('compares with the median of the previous 9 comparable sessions', () => {
    const prev = Array.from({ length: 9 }, (_, i) =>
      session({
        id: `p${i}`,
        startedAt: `2026-12-1${i % 6}T0${i}:00:00.000+09:00`,
        summary: summarizeTrials([resp(250 + i * 10)]),
      }),
    )
    const current = session({ id: 'c', startedAt: '2026-12-16T21:00:00.000+09:00', summary: summarizeTrials([resp(312)]) })
    // medians 250..330, median of those = 290
    const c = compareToRecent(current, [...prev, current])
    expect(c).toEqual({
      kind: 'diff',
      median: { mine: 312, usual: 290 },
      mean: { mine: 312, usual: 290 },
      score: { mine: 1, usual: 1 },
    })
    expect(comparisonLines(c)).toEqual([
      '中央値 312ms（いつも290）22ms遅め',
      '平均 312ms（いつも290）22ms遅め',
      'スコア 1.00（いつも1.00）同じ',
    ])
    // The count setting doesn't matter.
    const other = prev.map((s) => ({ ...s, protocol: pvtProtocolFor(30) }))
    expect(compareToRecent(current, other)?.kind).toBe('diff')
    const others = [
      session({ id: 'm', device: { ...prev[0].device, inputType: 'mouse' } }),
      session({ id: 'q', isPractice: true }),
      session({ id: 'e', excluded: true }),
      session({ id: 'a', status: 'aborted' }),
    ]
    expect(compareToRecent(current, [...prev.slice(0, 5), ...others])).toEqual({ kind: 'need', remaining: 4 })
    expect(comparisonLines({ kind: 'need', remaining: 4 })).toEqual(['比較はあと 4 回で表示されます'])
    // Sessions missing a value are left out of the count.
    const noScore = prev.map((s) => ({ ...s, summary: { ...s.summary, score: null } }))
    expect(compareToRecent(current, noScore)).toEqual({ kind: 'need', remaining: 9 })
    expect(compareToRecent({ ...current, summary: { ...current.summary, meanRtMs: null } }, prev)).toBeNull()
  })

  it('words the lines: faster, lower, same after rounding, the timeout note, thousands', () => {
    expect(
      comparisonLines(
        {
          kind: 'diff',
          median: { mine: 289.6, usual: 300.4 },
          mean: { mine: 3290, usual: 300 },
          score: { mine: 0.904, usual: 0.951 },
        },
        1,
      ),
    ).toEqual([
      '中央値 290ms（いつも300）10ms速め',
      '平均 3,290ms（いつも300）2,990ms遅め（反応なし1回を含む）',
      'スコア 0.90（いつも0.95）0.05低め',
    ])
    expect(
      comparisonLines({
        kind: 'diff',
        median: { mine: 300.2, usual: 300.4 },
        mean: { mine: 300, usual: 300 },
        score: { mine: 0.951, usual: 0.949 },
      }),
    ).toEqual(['中央値 300ms（いつも300）同じ', '平均 300ms（いつも300）同じ', 'スコア 0.95（いつも0.95）同じ'])
  })
})

describe('prompt', () => {
  const base = {
    now: new Date(2026, 11, 16, 12, 30),
    enabled: true,
    touch: true,
    sessions: [],
    dismissed: undefined,
  }

  it('prompts for the current 回 when nothing blocks it', () => {
    expect(pvtPromptSlot(base)).toBe('midday')
    expect(pvtPromptSlot({ ...base, now: new Date(2026, 11, 16, 3) })).toBeNull()
    expect(pvtPromptSlot({ ...base, enabled: false })).toBeNull()
    expect(pvtPromptSlot({ ...base, touch: false })).toBeNull()
  })

  it('not after completing that 回 today', () => {
    const s = { date: '2026-12-16', slot: 'midday' as const, status: 'completed' as const, startedAt: '2026-12-16T03:00:00.000Z' }
    expect(pvtPromptSlot({ ...base, sessions: [s] })).toBeNull()
  })

  it('waits 3 hours after the last start, aborted ones included', () => {
    // startedAt built from local time, so the test runs in any timezone.
    const local = (h: number, m: number) => new Date(2026, 11, 16, h, m).toISOString()
    const aborted = { date: '2026-12-16', slot: 'wake' as const, status: 'aborted' as const, startedAt: local(11, 50) }
    expect(pvtPromptSlot({ ...base, sessions: [aborted] })).toBeNull()
    expect(pvtPromptSlot({ ...base, now: new Date(2026, 11, 16, 14, 50), sessions: [aborted] })).toBe('midday')
  })

  it('respects today’s dismissals only', () => {
    expect(pvtPromptSlot({ ...base, dismissed: { date: '2026-12-16', slots: ['midday'], allDay: false } })).toBeNull()
    expect(pvtPromptSlot({ ...base, dismissed: { date: '2026-12-16', slots: ['wake'], allDay: true } })).toBeNull()
    expect(pvtPromptSlot({ ...base, dismissed: { date: '2026-12-15', slots: ['midday'], allDay: true } })).toBe('midday')
  })

  it('nextDismissed resets on a new day and accumulates within one', () => {
    const a = nextDismissed(undefined, '2026-12-16', 'wake', false)
    expect(a).toEqual({ date: '2026-12-16', slots: ['wake'], allDay: false })
    expect(nextDismissed(a, '2026-12-16', 'midday', true)).toEqual({ date: '2026-12-16', slots: ['wake', 'midday'], allDay: true })
    expect(nextDismissed(a, '2026-12-17', 'midday', false)).toEqual({ date: '2026-12-17', slots: ['midday'], allDay: false })
  })
})
