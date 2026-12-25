import { describe, expect, it } from 'vitest'
import { FULL_DAILY_PAGE } from '@/test/fullDailyPage'
import {
  applyCaffeineRules,
  CAFFEINE_TIME_BANDS,
  HEALTH_BUTTON_FIELDS,
  HEALTH_INPUT_FIELDS,
  HEALTH_LOG_KEY_GROUPS,
  HEALTH_LOG_KEYS,
  healthLogSummaryItems,
  HEALTH_SCALE_FIELDS,
  initialHealthLog,
  isHealthLogEmpty,
} from './healthLog'

describe('HEALTH_BUTTON_FIELDS', () => {
  it('has unique keys', () => {
    const keys = HEALTH_BUTTON_FIELDS.map((f) => f.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('has labels index-aligned with options and contiguous integer options', () => {
    for (const field of HEALTH_BUTTON_FIELDS) {
      if (field.kind !== 'scale') continue
      if (field.labels) expect(field.labels).toHaveLength(field.options.length)
      field.options.forEach((v, i) => {
        expect(Number.isInteger(v)).toBe(true)
        if (i > 0) expect(v).toBe(field.options[i - 1] + 1)
      })
    }
  })

  it('lists only keys known to HEALTH_LOG_KEYS', () => {
    for (const field of HEALTH_BUTTON_FIELDS) expect(HEALTH_LOG_KEYS).toContain(field.key)
  })

  it('places the caffeine time band right after the caffeine amount', () => {
    for (const list of [HEALTH_BUTTON_FIELDS, HEALTH_INPUT_FIELDS]) {
      const keys = list.map((f) => f.key)
      expect(keys.indexOf('caffeineLastTimeBand')).toBe(keys.indexOf('caffeineAmount') + 1)
    }
  })
})

describe('retired fields (集中力, 2026-12-16)', () => {
  it('leaves focusScore out of the daily input and the monthly summary', () => {
    expect(HEALTH_INPUT_FIELDS.map((f) => f.key)).not.toContain('focusScore')
  })

  it('keeps focusScore for import validation and storage', () => {
    expect(HEALTH_SCALE_FIELDS.map((f) => f.key)).toContain('focusScore')
    expect(HEALTH_LOG_KEYS).toContain('focusScore')
  })

  it('retires nothing else', () => {
    expect(HEALTH_BUTTON_FIELDS.length - HEALTH_INPUT_FIELDS.length).toBe(1)
  })
})

describe('CAFFEINE_TIME_BANDS', () => {
  it('keeps the stored values stable (exported JSON depends on them)', () => {
    expect(CAFFEINE_TIME_BANDS.map((b) => b.value)).toEqual(['morning', 'noon', 'evening', 'night'])
  })
})

describe('applyCaffeineRules', () => {
  it('clears the time band when 0 cups is chosen', () => {
    expect(applyCaffeineRules({ caffeineAmount: 0, caffeineLastTimeBand: 'night' }).caffeineLastTimeBand).toBeUndefined()
  })

  it('keeps the time band for 1+ cups and when the count is not entered', () => {
    expect(applyCaffeineRules({ caffeineAmount: 1, caffeineLastTimeBand: 'noon' }).caffeineLastTimeBand).toBe('noon')
    expect(applyCaffeineRules({ caffeineAmount: undefined, caffeineLastTimeBand: 'noon' }).caffeineLastTimeBand).toBe(
      'noon',
    )
  })
})

describe('isHealthLogEmpty', () => {
  it('is true when nothing is entered', () => {
    expect(isHealthLogEmpty({})).toBe(true)
    expect(isHealthLogEmpty({ customFlags: [null, null] })).toBe(true)
    // Pre-v11 undefined holes still read as empty.
    expect(isHealthLogEmpty({ customFlags: [undefined, undefined] as never })).toBe(true)
  })

  it('treats 0 as an entry, not as empty', () => {
    expect(isHealthLogEmpty({ alcoholAmount: 0 })).toBe(false)
    expect(isHealthLogEmpty({ caffeineAmount: 0 })).toBe(false)
  })

  it('is false when any single field is entered', () => {
    for (const key of HEALTH_LOG_KEYS) {
      expect(isHealthLogEmpty({ [key]: FULL_DAILY_PAGE[key] }), key).toBe(false)
    }
  })
})

describe('initialHealthLog', () => {
  const prev = { ...FULL_DAILY_PAGE, date: '2026-10-13' }

  it('prefills only bed/wake time from the previous day', () => {
    const log = initialHealthLog(undefined, prev)
    expect(log.bedTime).toBe(prev.bedTime)
    expect(log.wakeTime).toBe(prev.wakeTime)
    expect(log.caffeineAmount).toBeUndefined()
    expect(log.caffeineLastTimeBand).toBeUndefined()
    expect(log.alcoholAmount).toBeUndefined()
    expect(log.activityStartMinutes).toBeUndefined()
    expect(log.customFlags).toEqual([null, null, null, null, null])
  })

  it("loads every field of today's page", () => {
    const log = initialHealthLog(FULL_DAILY_PAGE, prev)
    for (const key of HEALTH_LOG_KEYS) expect(log[key], key).toEqual(FULL_DAILY_PAGE[key])
  })
})

describe('closed-header summary items (spec 2026-12-25)', () => {
  const flags = [
    { label: '朝食', visible: true },
    { label: '飲酒', visible: true },
    { label: '服薬', visible: false },
    { label: '  ', visible: true },
    { label: '', visible: false },
  ]

  it('groups every health-log key', () => {
    expect(Object.keys(HEALTH_LOG_KEY_GROUPS).sort()).toEqual([...HEALTH_LOG_KEYS].sort())
  })

  it("counts exactly the 'summary' keys: times, input fields, shown flags", () => {
    const keys = Object.entries(HEALTH_LOG_KEY_GROUPS)
      .filter(([, g]) => g === 'summary')
      .map(([k]) => k)
      .sort()
    const counted = ['bedTime', 'wakeTime', ...HEALTH_INPUT_FIELDS.map((f) => f.key), 'customFlags'].sort()
    expect(counted).toEqual(keys)
  })

  it('lists rows in screen order with shown flags only', () => {
    const items = healthLogSummaryItems(initialHealthLog(undefined, undefined), flags, new Set())
    expect(items.map((i) => i.id)).toEqual([
      'bedTime',
      'wakeTime',
      ...HEALTH_INPUT_FIELDS.map((f) => f.key),
      'customFlags.0',
      'customFlags.1',
    ])
    expect(items.every((i) => !i.entered)).toBe(true)
  })

  it('treats 0 as entered and drops the last cup on a 0-cup day', () => {
    const log = { ...initialHealthLog(undefined, undefined), alcoholAmount: 0, caffeineAmount: 0 }
    const items = healthLogSummaryItems(log, flags, new Set())
    expect(items.find((i) => i.id === 'alcoholAmount')?.entered).toBe(true)
    expect(items.some((i) => i.id === 'caffeineLastTimeBand')).toBe(false)
  })

  it('counts false flags as entered, null as not', () => {
    const log = { ...initialHealthLog(undefined, undefined), customFlags: [false, null, null, null, null] }
    const items = healthLogSummaryItems(log, flags, new Set())
    expect(items.find((i) => i.id === 'customFlags.0')?.entered).toBe(true)
    expect(items.find((i) => i.id === 'customFlags.1')?.entered).toBe(false)
  })

  it('does not count carried-over times until saved', () => {
    const log = initialHealthLog(undefined, { date: '2026-12-24', bedTime: '23:30', wakeTime: '07:00' } as never)
    const unsaved = healthLogSummaryItems(log, flags, new Set(['bedTime', 'wakeTime']))
    expect(unsaved.filter((i) => i.entered)).toEqual([])
    const saved = healthLogSummaryItems(log, flags, new Set())
    expect(saved.filter((i) => i.entered).map((i) => i.id)).toEqual(['bedTime', 'wakeTime'])
  })
})
