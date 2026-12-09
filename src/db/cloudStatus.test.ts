import { describe, expect, it } from 'vitest'
import {
  formatLastSynced,
  isSyncStopped,
  nextSyncSettled,
  patternEditBlockReason,
  shouldClearJoining,
  STALE_JOINING_MS,
  successfulSyncTime,
} from './cloudStatus'

const loggedIn = { isLoggedIn: true }

describe('isSyncStopped', () => {
  const base = { hasUrl: true, user: loggedIn, online: true }

  it('an error while logged in and online is stopped', () => {
    expect(isSyncStopped({ ...base, syncState: { phase: 'error' } })).toBe(true)
  })

  it('offline is never stopped (normal on a phone)', () => {
    expect(isSyncStopped({ ...base, online: false, syncState: { phase: 'error' } })).toBe(false)
    expect(isSyncStopped({ ...base, syncState: { phase: 'offline' } })).toBe(false)
  })

  it('an expired licence is stopped even though the addon reports phase offline', () => {
    expect(isSyncStopped({ ...base, syncState: { phase: 'offline', license: 'expired' } })).toBe(true)
    expect(isSyncStopped({ ...base, user: { isLoggedIn: true, license: { status: 'deactivated' } }, syncState: { phase: 'in-sync' } })).toBe(true)
  })

  it('not without a URL, not logged out, not while syncing normally', () => {
    expect(isSyncStopped({ ...base, hasUrl: false, syncState: { phase: 'error' } })).toBe(false)
    expect(isSyncStopped({ ...base, user: { isLoggedIn: false }, syncState: { phase: 'error' } })).toBe(false)
    for (const phase of ['initial', 'not-in-sync', 'pushing', 'pulling', 'in-sync'] as const) {
      expect(isSyncStopped({ ...base, syncState: { phase } })).toBe(false)
    }
  })
})

describe('nextSyncSettled', () => {
  it('settles on in-sync and stays settled through later push/pull', () => {
    let s = nextSyncSettled(false, 'pulling', false)
    expect(s).toBe(false)
    s = nextSyncSettled(s, 'in-sync', false)
    expect(s).toBe(true)
    s = nextSyncSettled(s, 'pushing', false)
    expect(s).toBe(true)
    s = nextSyncSettled(s, 'pulling', false)
    expect(s).toBe(true)
  })

  it('error, offline and the auto-create pause unsettle it', () => {
    expect(nextSyncSettled(true, 'error', false)).toBe(false)
    expect(nextSyncSettled(true, 'offline', false)).toBe(false)
    expect(nextSyncSettled(true, 'in-sync', true)).toBe(false)
  })
})

describe('patternEditBlockReason', () => {
  it('only blocks when logged in and not settled, with a reason by connectivity', () => {
    expect(patternEditBlockReason({ loggedIn: false, settled: false, online: true })).toBeNull()
    expect(patternEditBlockReason({ loggedIn: true, settled: true, online: false })).toBeNull()
    expect(patternEditBlockReason({ loggedIn: true, settled: false, online: false })).toBe('ネットにつながると編集できます')
    expect(patternEditBlockReason({ loggedIn: true, settled: false, online: true })).toContain('受け取るまで')
  })
})

describe('shouldClearJoining', () => {
  const now = 1_000_000_000
  const base = {
    mark: { at: now - 1000 },
    user: { userId: 'u1', isLoggedIn: true },
    syncedRealms: ['rlm-public'],
    loginInProgress: false,
    atStartup: false,
    now,
  }

  it('clears once the first pull as the logged-in user has landed', () => {
    expect(shouldClearJoining(base)).toBe(false)
    expect(shouldClearJoining({ ...base, syncedRealms: ['rlm-public', 'u1'] })).toBe(true)
  })

  it('never clears during a login, even if everything else says so', () => {
    expect(shouldClearJoining({ ...base, syncedRealms: ['u1'], loginInProgress: true })).toBe(false)
  })

  it('logged out: keeps a fresh mark (a login may be underway) and clears an old one only at startup', () => {
    const loggedOut = { ...base, user: { userId: 'unauthorized', isLoggedIn: false } }
    expect(shouldClearJoining({ ...loggedOut, atStartup: true })).toBe(false)
    const old = { ...loggedOut, mark: { at: now - STALE_JOINING_MS } }
    expect(shouldClearJoining({ ...old, atStartup: false })).toBe(false)
    expect(shouldClearJoining({ ...old, atStartup: true })).toBe(true)
  })

  it('not while the login state is loading, and nothing to do without a mark', () => {
    expect(shouldClearJoining({ ...base, mark: { at: 0 }, user: { isLoading: true }, atStartup: true })).toBe(false)
    expect(shouldClearJoining({ ...base, mark: null, syncedRealms: ['u1'] })).toBe(false)
  })
})

describe('last sync time', () => {
  it('uses the addon timestamp only when the sync succeeded', () => {
    const t = new Date('2026-12-07T05:32:00Z')
    expect(successfulSyncTime({ timestamp: t })).toEqual(t)
    expect(successfulSyncTime({ timestamp: t, error: 'Error: boom' })).toBeUndefined()
    expect(successfulSyncTime(undefined)).toBeUndefined()
  })

  it('formats today as 今日 and other days with the date', () => {
    const now = new Date(2026, 11, 7, 20, 0)
    expect(formatLastSynced(new Date(2026, 11, 7, 14, 32), now)).toBe('今日 14:32')
    expect(formatLastSynced(new Date(2026, 11, 6, 9, 5), now)).toBe('12月6日 9:05')
  })
})
