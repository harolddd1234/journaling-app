import { describe, expect, it } from 'vitest'
import { isJumpableDate } from './date'

describe('isJumpableDate (daily page jump-to-date, 2026-12-16)', () => {
  it('accepts real days within 2000-2099, future ones included', () => {
    expect(isJumpableDate('2026-12-16')).toBe(true)
    expect(isJumpableDate('2000-01-01')).toBe(true)
    expect(isJumpableDate('2099-12-31')).toBe(true)
    expect(isJumpableDate('2024-02-29')).toBe(true)
  })

  it('rejects empty, half-typed, out-of-range and non-existent dates', () => {
    expect(isJumpableDate('')).toBe(false)
    expect(isJumpableDate('0002-12-16')).toBe(false)
    expect(isJumpableDate('0202-12-16')).toBe(false)
    expect(isJumpableDate('1999-12-31')).toBe(false)
    expect(isJumpableDate('2100-01-01')).toBe(false)
    expect(isJumpableDate('2026-02-30')).toBe(false)
    expect(isJumpableDate('2026-13-01')).toBe(false)
    expect(isJumpableDate('2026-1-01')).toBe(false)
  })
})
