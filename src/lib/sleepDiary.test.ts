import { describe, expect, it } from 'vitest'
import { toLocalIso } from './date'
import {
  ACTIVITY_START_OPTIONS,
  clampSleepMinutes,
  SLEEP_LATENCY_OPTIONS,
  SLEEP_MINUTES_MAX,
  WASO_OPTIONS,
  hasSleepDiary,
  inBedToWakeMinutes,
  isValidTime,
  sleepDiaryWarnings,
  validAwakenings,
  validSleepMinutes,
} from './sleepDiary'

describe('sleep diary', () => {
  it('has ascending, unique minute buttons within range (9 at most: one grid row)', () => {
    for (const opts of [SLEEP_LATENCY_OPTIONS, WASO_OPTIONS, ACTIVITY_START_OPTIONS]) {
      expect(opts.length).toBeLessThanOrEqual(9)
      opts.forEach((n, i) => {
        expect(n).toBeGreaterThanOrEqual(0)
        expect(n).toBeLessThanOrEqual(SLEEP_MINUTES_MAX)
        if (i > 0) expect(n).toBeGreaterThan(opts[i - 1])
      })
    }
    expect([...WASO_OPTIONS]).toEqual([0, 5, 10, 15, 30, 45, 60, 90, 120])
    expect([...ACTIVITY_START_OPTIONS]).toEqual([0, 5, 10, 15, 30, 45, 60, 90, 120])
  })

  it('does not count 布団を出るまで (activityStartMinutes) as a diary value', () => {
    expect(hasSleepDiary({ activityStartMinutes: 10 })).toBe(false)
    expect(sleepDiaryWarnings({ inBedTime: undefined, wakeTime: '07:00', activityStartMinutes: 600 })).toEqual([])
  })

  it('resolves inBedTime to the previous day from 12:00', () => {
    expect(inBedToWakeMinutes('23:30', '07:00')).toBe(450)
    expect(inBedToWakeMinutes('12:00', '07:00')).toBe(19 * 60)
    expect(inBedToWakeMinutes('00:30', '07:00')).toBe(390)
    expect(inBedToWakeMinutes('11:59', '07:00')).toBe(-299)
  })

  it('warns only when a diary field is present', () => {
    expect(sleepDiaryWarnings({ bedTime: '23:00', wakeTime: '07:00' })).toEqual([])
    expect(sleepDiaryWarnings({ inBedTime: '23:00', wakeTime: '07:00' })).toEqual([])
    expect(sleepDiaryWarnings({ inBedTime: '08:00', wakeTime: '07:00' })).toHaveLength(1)
    expect(sleepDiaryWarnings({ inBedTime: '23:00', wakeTime: '07:00', sleepLatencyMin: 300, wasoMin: 180 })).toHaveLength(1)
    expect(sleepDiaryWarnings({ inBedTime: '23:00', wakeTime: '07:00', sleepLatencyMin: 30, wasoMin: 0 })).toEqual([])
    expect(sleepDiaryWarnings({ sleepLatencyMin: 30 })).toEqual([])
  })

  it('keeps 0 as an answer', () => {
    expect(hasSleepDiary({ awakeningsCount: 0 })).toBe(true)
    expect(hasSleepDiary({ bedTime: '23:00' })).toBe(false)
  })

  it('validates import values without clamping', () => {
    expect(validSleepMinutes(0)).toBe(0)
    expect(validSleepMinutes(600)).toBe(600)
    expect(validSleepMinutes(601)).toBeUndefined()
    expect(validSleepMinutes(12.5)).toBeUndefined()
    expect(validSleepMinutes('30')).toBeUndefined()
    expect(validAwakenings(5)).toBe(5)
    expect(validAwakenings(6)).toBeUndefined()
    expect(isValidTime('23:59')).toBe(true)
    expect(isValidTime('24:00')).toBe(false)
    expect(isValidTime('7:00')).toBe(false)
    expect(clampSleepMinutes(999)).toBe(600)
    expect(clampSleepMinutes(-3)).toBe(0)
  })

  it('toLocalIso carries the device offset', () => {
    const d = new Date(2026, 11, 16, 9, 12, 3, 120)
    const s = toLocalIso(d)
    expect(s.startsWith('2026-12-16T09:12:03.120')).toBe(true)
    expect(Date.parse(s)).toBe(d.getTime())
  })
})
