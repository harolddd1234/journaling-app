import { describe, expect, it } from 'vitest'
import { needsSyncRestart } from './cloudRecovery'

const base = {
  hasUrl: true,
  online: true,
  initiallySynced: true as boolean | undefined,
  syncedRealms: ['rlm-public', 'u1'],
  user: { userId: 'u1', isLoggedIn: true },
  phase: 'error' as string | undefined,
}

describe('needsSyncRestart', () => {
  it('the first sync never completed and nothing runs', () => {
    expect(needsSyncRestart({ ...base, initiallySynced: undefined })).toBe(true)
    expect(needsSyncRestart({ ...base, initiallySynced: undefined, phase: 'offline' })).toBe(true)
  })

  it('logged in but this user’s first pull was interrupted', () => {
    expect(needsSyncRestart({ ...base, syncedRealms: ['rlm-public'] })).toBe(true)
  })

  it('not while syncing, not when already synced, not offline, not without a URL', () => {
    expect(needsSyncRestart({ ...base, initiallySynced: undefined, phase: 'pulling' })).toBe(false)
    expect(needsSyncRestart(base)).toBe(false)
    expect(needsSyncRestart({ ...base, initiallySynced: undefined, online: false })).toBe(false)
    expect(needsSyncRestart({ ...base, initiallySynced: undefined, hasUrl: false })).toBe(false)
  })

  it('logged out with the anonymous first sync done: nothing to restart', () => {
    expect(needsSyncRestart({ ...base, user: { userId: 'unauthorized', isLoggedIn: false }, syncedRealms: [] })).toBe(false)
  })
})
