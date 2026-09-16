import { describe, expect, it } from 'vitest'
import { pickDailyMessage } from './dailyMessageSelection'
import type { DailyMessage } from './dailyMessages'

const POOL: DailyMessage[] = [
  { id: 'a', text: 'A', author: 'Author A', description: 'Description A' },
  { id: 'b', text: 'B', author: 'Author B', description: 'Description B' },
  { id: 'c', text: 'C', author: 'Author C', description: 'Description C' },
]

describe('pickDailyMessage', () => {
  it('is deterministic for the same date', () => {
    const first = pickDailyMessage('2026-09-15', POOL, undefined)
    const second = pickDailyMessage('2026-09-15', POOL, undefined)
    expect(second).toEqual(first)
  })

  it('picks a message from the pool for an unset lastShownId', () => {
    const picked = pickDailyMessage('2026-09-15', POOL, undefined)
    expect(POOL).toContainEqual(picked)
  })

  it('shifts to the next message when the candidate matches lastShownId', () => {
    const candidate = pickDailyMessage('2026-09-15', POOL, undefined)
    const withLastShown = pickDailyMessage('2026-09-15', POOL, candidate.id)
    const candidateIndex = POOL.findIndex((m) => m.id === candidate.id)
    const expected = POOL[(candidateIndex + 1) % POOL.length]
    expect(withLastShown).toEqual(expected)
  })

  it('wraps around to the first message when the last pool entry is shifted', () => {
    const lastEntry = POOL[POOL.length - 1]
    // Finds a date whose candidate is the pool's last entry, so the shift
    // wraps back to index 0 instead of going out of bounds.
    let dateWithLastCandidate: string | undefined
    for (let day = 1; day <= 31; day++) {
      const dateStr = `2026-01-${String(day).padStart(2, '0')}`
      if (pickDailyMessage(dateStr, POOL, undefined).id === lastEntry.id) {
        dateWithLastCandidate = dateStr
        break
      }
    }
    expect(dateWithLastCandidate).toBeDefined()
    const shifted = pickDailyMessage(dateWithLastCandidate as string, POOL, lastEntry.id)
    expect(shifted).toEqual(POOL[0])
  })

  it('falls back to the plain candidate when lastShownId no longer exists in the pool', () => {
    const candidate = pickDailyMessage('2026-09-15', POOL, undefined)
    const withMissingLastShown = pickDailyMessage('2026-09-15', POOL, 'no-longer-in-pool')
    expect(withMissingLastShown).toEqual(candidate)
  })
})
