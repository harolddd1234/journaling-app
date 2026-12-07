import { describe, expect, it } from 'vitest'
import { checkAutoCreatePaused, isAutoCreatePaused } from './syncGate'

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
