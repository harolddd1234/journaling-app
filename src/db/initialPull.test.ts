import { describe, expect, it } from 'vitest'
import { isReceivingTable, shouldPullOnStart } from './initialPull'

describe('shouldPullOnStart', () => {
  const base = { hasUrl: true, loggedIn: true, loginInProgress: false, joining: false }

  it('pulls on every start while logged in', () => {
    expect(shouldPullOnStart(base)).toBe(true)
  })

  it('not without a URL, logged out, during a login or a pending join (the addon pulls then)', () => {
    expect(shouldPullOnStart({ ...base, hasUrl: false })).toBe(false)
    expect(shouldPullOnStart({ ...base, loggedIn: false })).toBe(false)
    expect(shouldPullOnStart({ ...base, loginInProgress: true })).toBe(false)
    expect(shouldPullOnStart({ ...base, joining: true })).toBe(false)
  })
})

describe('isReceivingTable', () => {
  const base = { hasUrl: true, loggedIn: true, initiallySynced: false, pulledThisRun: false, count: 0 }

  it('shows while the table is unreceived, empty, and this run has not pulled yet', () => {
    expect(isReceivingTable(base)).toBe(true)
  })

  it('hides once received, once this run pulled (server never clears the mark), or with notes', () => {
    expect(isReceivingTable({ ...base, initiallySynced: true })).toBe(false)
    expect(isReceivingTable({ ...base, initiallySynced: undefined })).toBe(false)
    expect(isReceivingTable({ ...base, pulledThisRun: true })).toBe(false)
    expect(isReceivingTable({ ...base, count: 1 })).toBe(false)
  })

  it('hides without a URL or logged out', () => {
    expect(isReceivingTable({ ...base, hasUrl: false })).toBe(false)
    expect(isReceivingTable({ ...base, loggedIn: false })).toBe(false)
  })
})
