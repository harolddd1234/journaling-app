import { describe, expect, it } from 'vitest'
import { shouldPromptWeeklyExport } from './appSettings'

describe('shouldPromptWeeklyExport', () => {
  it('prompts when lastExportPromptWeekKey is unset (never shown)', () => {
    expect(shouldPromptWeeklyExport({ lastExportPromptWeekKey: undefined }, '2026-W37')).toBe(true)
  })

  it('does not prompt again within the same week it was already shown', () => {
    expect(shouldPromptWeeklyExport({ lastExportPromptWeekKey: '2026-W37' }, '2026-W37')).toBe(false)
  })

  it('prompts again once the week has changed', () => {
    expect(shouldPromptWeeklyExport({ lastExportPromptWeekKey: '2026-W36' }, '2026-W37')).toBe(true)
  })
})
