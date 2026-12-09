import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  checkAutoCreatePaused,
  clearJoining,
  isAutoCreatePaused,
  isLoginInProgress,
  joiningBlocksWrites,
  JOINING_KEY,
  readJoiningMark,
  setJoining,
  setLoginInProgress,
} from './syncGate'

function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  }
}

describe('joining mark (段階④)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage())
  })
  afterEach(() => {
    setLoginInProgress(false)
    vi.unstubAllGlobals()
  })

  it('sets, reads and clears the mark with its time', () => {
    expect(readJoiningMark()).toBeNull()
    setJoining(1234)
    expect(readJoiningMark()).toEqual({ at: 1234 })
    clearJoining()
    expect(readJoiningMark()).toBeNull()
  })

  it('a mark in an unknown form still counts, as an old one', () => {
    localStorage.setItem(JOINING_KEY, '1')
    expect(readJoiningMark()).toEqual({ at: 0 })
  })

  it('the login-in-progress flag is in memory only', () => {
    setLoginInProgress(true)
    expect(isLoginInProgress()).toBe(true)
    expect(readJoiningMark()).toBeNull()
  })

  it('without a DB URL nothing blocks writes, mark or not', () => {
    setJoining()
    setLoginInProgress(true)
    expect(joiningBlocksWrites()).toBe(false)
  })
})

const user = { userId: 'u1', isLoggedIn: true }

describe('isAutoCreatePaused', () => {
  it('never pauses without a DB URL (stage ③ as shipped, or rolled back by unsetting it)', () => {
    expect(isAutoCreatePaused({ hasUrl: false, user, syncedRealms: [], joining: true })).toBe(false)
    expect(isAutoCreatePaused({ hasUrl: false, user: undefined, syncedRealms: undefined, joining: false })).toBe(false)
  })

  it('pauses right after login even though a pre-login sync already ran', () => {
    // With a URL the addon syncs once before login, so serverRevision is set
    // but the user's realm isn't in `realms` yet.
    expect(isAutoCreatePaused({ hasUrl: true, user, syncedRealms: ['rlm-public'], joining: false })).toBe(true)
  })

  it('resumes once a sync as that user has completed', () => {
    expect(isAutoCreatePaused({ hasUrl: true, user, syncedRealms: ['rlm-public', 'u1'], joining: false })).toBe(false)
  })

  it('pauses while the login state is loading or a join is pending; not when logged out', () => {
    expect(isAutoCreatePaused({ hasUrl: true, user: { isLoading: true }, syncedRealms: [], joining: false })).toBe(true)
    expect(isAutoCreatePaused({ hasUrl: true, user: undefined, syncedRealms: [], joining: false })).toBe(true)
    expect(isAutoCreatePaused({ hasUrl: true, user: { isLoggedIn: false }, syncedRealms: [], joining: true })).toBe(true)
    expect(isAutoCreatePaused({ hasUrl: true, user: { userId: 'unauthorized', isLoggedIn: false }, syncedRealms: [], joining: false })).toBe(false)
  })

  it('the real DB (no URL in tests) is not paused', async () => {
    expect(await checkAutoCreatePaused()).toBe(false)
  })
})
