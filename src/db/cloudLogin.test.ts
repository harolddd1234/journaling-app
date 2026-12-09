import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DXCAlert, DXCUserInteraction } from 'dexie-cloud-addon'
import { db } from './schema'
import {
  alertText,
  clearFlow,
  FLOW_TTL_MS,
  LoginSession,
  prepareJoin,
  readFlow,
  RecordsAppearedError,
  routeInteraction,
  saveFlow,
  type CloudLike,
} from './cloudLogin'
import { isLoginInProgress, readJoiningMark, setLoginInProgress } from './syncGate'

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

const tick = () => new Promise((r) => setTimeout(r, 0))

/** A stand-in for db.cloud: login() waits until the test settles it; questions are pushed with ask(). */
function fakeCloud() {
  let listener: ((i: DXCUserInteraction | undefined) => void) | undefined
  let current: DXCUserInteraction | undefined
  const logins: { hints: unknown; resolve: () => void; reject: (e: unknown) => void }[] = []
  const cloud: CloudLike & { sync: ReturnType<typeof vi.fn> } = {
    login: (hints) =>
      new Promise<void>((resolve, reject) => {
        logins.push({ hints, resolve, reject })
      }),
    sync: vi.fn(async () => {}),
    userInteraction: {
      subscribe(fn) {
        listener = fn
        fn(current)
        return { unsubscribe: () => (listener = undefined) }
      },
    },
  }
  function ask(type: DXCUserInteraction['type'], alerts: DXCAlert[] = []) {
    const login = logins[logins.length - 1]
    const i = {
      type,
      title: '',
      alerts,
      fields: {},
      submitLabel: 'OK',
      cancelLabel: 'Cancel',
      onSubmit: vi.fn(() => {
        current = undefined
        listener?.(undefined)
      }),
      onCancel: vi.fn(() => {
        current = undefined
        listener?.(undefined)
        login.reject(new Error('User cancelled'))
      }),
    } as unknown as DXCUserInteraction
    current = i
    listener?.(i)
    return i
  }
  return { cloud, ask, logins }
}

const invalidOtp: DXCAlert = { type: 'error', messageCode: 'INVALID_OTP', message: 'bad', messageParams: {} }

function joinSession(cloud: CloudLike, extra: Partial<ConstructorParameters<typeof LoginSession>[1]> = {}) {
  const prepare = vi.fn(async () => {})
  const abandon = vi.fn()
  const inProgress = vi.fn()
  const s = new LoginSession(cloud, {
    join: true,
    prepareJoin: prepare,
    abandonJoin: abandon,
    setInProgress: inProgress,
    ...extra,
  })
  s.attach()
  return { s, prepare, abandon, inProgress }
}

describe('messages and routing', () => {
  it('maps the addon alerts to Japanese; the code-sent notice is the page’s own', () => {
    expect(alertText(invalidOtp)).toBe('コードが違うか、期限が切れています')
    expect(alertText({ type: 'info', messageCode: 'OTP_SENT', message: '', messageParams: {} })).toBeNull()
    expect(alertText({ type: 'error', messageCode: 'GENERIC_ERROR', message: 'x', messageParams: {} })).toContain('通信状態')
  })

  it('does not show addon warnings (e.g. the evaluation-period notice) as errors', () => {
    expect(
      alertText({ type: 'warning', messageCode: 'GENERIC_WARNING', message: 'Your evaluation ends in 30 days', messageParams: {} }),
    ).toBeNull()
  })

  it('routes code/email/alert and cancels everything else', () => {
    const t = (type: string) => routeInteraction({ type } as DXCUserInteraction)
    expect(t('otp')).toBe('code')
    expect(t('email')).toBe('email')
    expect(t('message-alert')).toBe('alert')
    expect(t('logout-confirmation')).toBe('cancel')
    expect(t('generic')).toBe('cancel')
  })
})

describe('LoginSession: 「捨てて合わせる」', () => {
  it('keeps the records until the code is sent, wipes once, and finishes', async () => {
    const { cloud, ask, logins } = fakeCloud()
    const { s, prepare, abandon } = joinSession(cloud)
    s.start('me@example.com')
    expect(logins[0].hints).toEqual({ email: 'me@example.com', grant_type: 'otp' })
    const first = ask('otp')
    expect(s.getState().phase).toBe('code')
    expect(prepare).not.toHaveBeenCalled()

    await s.submitCode(' 12345678 ')
    expect(prepare).toHaveBeenCalledTimes(1)
    expect(first.onSubmit).toHaveBeenCalledWith({ otp: '12345678' })
    expect(s.getState().cleared).toBe(true)

    // Wrong code: the addon asks again; no second wipe.
    const again = ask('otp', [invalidOtp])
    expect(s.getState()).toMatchObject({ phase: 'code', message: 'コードが違うか、期限が切れています' })
    await s.submitCode('87654321')
    expect(prepare).toHaveBeenCalledTimes(1)
    expect(again.onSubmit).toHaveBeenCalled()

    logins[0].resolve()
    await tick()
    expect(s.getState().phase).toBe('done')
    expect(abandon).not.toHaveBeenCalled()
  })

  it('giving up at the code step (before sending) leaves everything as it was', async () => {
    const { cloud, ask } = fakeCloud()
    const { s, prepare, abandon } = joinSession(cloud)
    s.start('me@example.com')
    ask('otp')
    s.cancel()
    await tick()
    expect(s.getState().phase).toBe('idle')
    expect(prepare).not.toHaveBeenCalled()
    expect(abandon).not.toHaveBeenCalled()
  })

  it('a failure after the wipe (expired code, network) ends in the "空になっています" state and lifts the mark', async () => {
    const { cloud, ask, logins } = fakeCloud()
    const { s, abandon, inProgress } = joinSession(cloud)
    s.start('me@example.com')
    ask('otp')
    await s.submitCode('1')
    logins[0].reject(new Error('HttpError 400'))
    await tick()
    expect(s.getState().phase).toBe('failed')
    expect(abandon).toHaveBeenCalledTimes(1)
    expect(inProgress).toHaveBeenLastCalledWith(false)
  })

  it('a failed wipe cancels the login and keeps the records', async () => {
    const { cloud, ask } = fakeCloud()
    const { s, abandon } = joinSession(cloud, { prepareJoin: vi.fn(async () => Promise.reject(new Error('x'))) })
    s.start('me@example.com')
    const i = ask('otp')
    await s.submitCode('1')
    await tick()
    expect(i.onCancel).toHaveBeenCalled()
    expect(i.onSubmit).not.toHaveBeenCalled()
    expect(s.getState().phase).toBe('error')
    expect(s.getState().message).toContain('記録はそのまま残っています')
    expect(abandon).toHaveBeenCalled()
  })

  it('a silent join that finds new records goes back to the 三択', async () => {
    const { cloud, ask } = fakeCloud()
    const { s, abandon } = joinSession(cloud, {
      silentJoin: true,
      prepareJoin: vi.fn(async () => Promise.reject(new RecordsAppearedError())),
    })
    s.start('me@example.com')
    ask('otp')
    await s.submitCode('1')
    await tick()
    expect(s.getState().phase).toBe('recordsAppeared')
    expect(abandon).toHaveBeenCalled()
  })

  it('コードを送り直す asks for a new code; the cancelled attempt is ignored', async () => {
    const { cloud, ask, logins } = fakeCloud()
    const { s } = joinSession(cloud)
    s.start('me@example.com')
    const first = ask('otp')
    s.resend()
    await tick()
    expect(first.onCancel).toHaveBeenCalled()
    expect(logins).toHaveLength(2)
    expect(s.getState().phase).toBe('sending')
    ask('otp')
    expect(s.getState().phase).toBe('code')
  })
})

describe('LoginSession: other questions', () => {
  it('message-alert waits for OK; unknown questions are cancelled', async () => {
    const { cloud, ask } = fakeCloud()
    const s = new LoginSession(cloud, { join: false, setInProgress: () => {} })
    s.attach()
    s.start('me@example.com')
    const alert = ask('message-alert', [{ type: 'error', messageCode: 'GENERIC_ERROR', message: 'x', messageParams: {} }])
    expect(s.getState().phase).toBe('alert')
    s.acknowledgeAlert()
    expect(alert.onSubmit).toHaveBeenCalledWith({})
    const odd = ask('logout-confirmation')
    expect(odd.onCancel).toHaveBeenCalled()
  })

  it('ログインし直す: no email in the hints, the email question is answered with the current address', async () => {
    const { cloud, ask, logins } = fakeCloud()
    const s = new LoginSession(cloud, { join: false, fixedEmail: 'me@example.com', setInProgress: () => {} })
    s.attach()
    s.start()
    expect(logins[0].hints).toEqual({ grant_type: 'otp' })
    const q = ask('email')
    expect(q.onSubmit).toHaveBeenCalledWith({ email: 'me@example.com' })
    ask('otp')
    expect(s.getState().phase).toBe('code')
  })

  it('ログインし直す with tokens still good: done without asking, and a sync is started', async () => {
    const { cloud, logins } = fakeCloud()
    const s = new LoginSession(cloud, { join: false, fixedEmail: 'me@example.com', setInProgress: () => {} })
    s.attach()
    s.start()
    logins[0].resolve()
    await tick()
    expect(s.getState()).toMatchObject({ phase: 'done', resynced: true })
    expect(cloud.sync).toHaveBeenCalled()
  })

  it('a closed page cancels whatever is still asked', () => {
    const { cloud, ask } = fakeCloud()
    const s = new LoginSession(cloud, { join: false, setInProgress: () => {} })
    s.attach()
    s.start('me@example.com')
    const i = ask('otp')
    s.detach()
    expect(i.onCancel).toHaveBeenCalled()
  })
})

describe('prepareJoin and the remembered flow', () => {
  beforeEach(async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    await Promise.all(db.tables.map((t) => t.clear()))
  })
  afterEach(() => {
    setLoginInProgress(false)
    vi.unstubAllGlobals()
  })

  it('sets the mark and the in-progress flag, snapshots, and empties the synced tables', async () => {
    await db.dailyPages.put({ date: '2026-12-01', highlight: 'x' } as never)
    await prepareJoin({ silent: false })
    expect(readJoiningMark()).not.toBeNull()
    expect(isLoginInProgress()).toBe(true)
    expect(await db.dailyPages.count()).toBe(0)
    expect(await db._importSnapshots.count()).toBe(1)
  })

  it('a silent join refuses when records exist (and touches nothing)', async () => {
    await db.dailyPages.put({ date: '2026-12-01', highlight: 'x' } as never)
    await expect(prepareJoin({ silent: true })).rejects.toBeInstanceOf(RecordsAppearedError)
    expect(await db.dailyPages.count()).toBe(1)
  })

  it('no snapshot when there was nothing to keep', async () => {
    await prepareJoin({ silent: true })
    expect(await db._importSnapshots.count()).toBe(0)
  })

  it('a remembered flow expires after 30 minutes', () => {
    saveFlow({ mode: 'start', join: true, silentJoin: false, backupSaved: true }, 1_000)
    expect(readFlow(1_000 + FLOW_TTL_MS)).toMatchObject({ mode: 'start', join: true, backupSaved: true })
    expect(readFlow(1_000 + FLOW_TTL_MS + 1)).toBeNull()
    clearFlow()
    expect(readFlow(1_000)).toBeNull()
  })
})
