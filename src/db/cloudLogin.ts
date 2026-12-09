import { useEffect } from 'react'
import { useObservable } from 'dexie-react-hooks'
import type { DXCAlert, DXCUserInteraction } from 'dexie-cloud-addon'
import { db } from './schema'
import { downloadDataExport, EXPORT_TABLE_NAMES, saveBackup } from './export'
import { clearSyncedTables, summarizeLocalRecords } from './localRecords'
import { clearJoining, hasCloudUrl, setJoining, setLoginInProgress } from './syncGate'
import { clearLastSynced } from './cloudStatus'

// ログイン・ログアウト (クラウド同期 段階④b, spec 更新履歴「段階④の決定」).
// The addon's own login GUI is off (customLoginGui); it asks for an email,
// a code or an acknowledgement through db.cloud.userInteraction and waits
// until the app answers (onSubmit/onCancel). A LoginSession drives one login
// from the login page; anything asked while no session is open is cancelled.

// --- messages ----------------------------------------------------------------

const GENERIC_ERROR = 'うまくいきませんでした。通信状態を確かめて、もう一度お試しください'

/** Japanese text for the addon's alerts; null for the ones the page already says in its own words. */
export function alertText(alert: DXCAlert): string | null {
  switch (alert.messageCode) {
    case 'OTP_SENT':
      return null
    case 'INVALID_OTP':
      return 'コードが違うか、期限が切れています'
    case 'INVALID_EMAIL':
      return 'メールアドレスの形を確かめてください'
    case 'USER_NOT_REGISTERED':
    case 'USER_NOT_ACCEPTED':
    case 'NO_SEATS_AVAILABLE':
    case 'LICENSE_LIMIT_REACHED':
    case 'USER_DEACTIVATED':
      return 'このメールアドレスではログインできません（クラウド側で受け付けていません）'
    default:
      // 'warning' (e.g. the evaluation-period notice) and 'info' are not errors:
      // showing them as the generic error would read as a failed login.
      return alert.type === 'error' ? GENERIC_ERROR : null
  }
}

function firstAlertText(alerts: readonly DXCAlert[] | undefined): string | null {
  for (const a of alerts ?? []) {
    const t = alertText(a)
    if (t !== null) return t
  }
  return null
}

export type InteractionRoute = 'code' | 'email' | 'alert' | 'cancel'

export function routeInteraction(i: DXCUserInteraction): InteractionRoute {
  switch (i.type) {
    case 'otp':
      return 'code'
    case 'email':
      return 'email'
    case 'message-alert':
      return 'alert'
    default:
      // logout-confirmation (the logout checks pending changes itself), the
      // OAuth provider picker, anything unknown.
      return 'cancel'
  }
}

// --- the session ---------------------------------------------------------------

export interface CloudLike {
  login(hints: { email?: string; grant_type: 'otp' }): Promise<unknown>
  sync(): Promise<void>
  userInteraction: {
    subscribe(fn: (i: DXCUserInteraction | undefined) => void): { unsubscribe(): void }
  }
}

export interface SessionOptions {
  /** 「捨てて合わせる」 (also chosen silently for a device without records): wipe right before sending the code. */
  join: boolean
  /** The join was chosen silently (no records when the page opened). */
  silentJoin?: boolean
  /** ログインし直す: answer the addon's email question with this address; the user can't change it. */
  fixedEmail?: string
  /** Injected for tests; defaults to prepareJoin/abandonJoin/setLoginInProgress below. */
  prepareJoin?: (opts: { silent: boolean }) => Promise<void>
  abandonJoin?: () => void
  setInProgress?: (value: boolean) => void
}

export type SessionPhase =
  | 'idle' // the page's own email form
  | 'sending' // waiting for the addon / server
  | 'email' // the addon asks for the email again (invalid address, policy)
  | 'code'
  | 'alert' // the addon shows a message and waits for OK
  | 'verifying'
  | 'done'
  | 'failed' // the device was wiped but the login didn't finish
  | 'recordsAppeared' // silent join, but records were written meanwhile: back to the 三択
  | 'error'

export interface SessionState {
  phase: SessionPhase
  email: string
  message: string | null
  /** The 7 tables were wiped for a join. */
  cleared: boolean
  /** ログインし直す finished without asking anything (the tokens were still good). */
  resynced: boolean
}

/** A silent join found records written since the page opened (the 三択 must be shown). */
export class RecordsAppearedError extends Error {}

export class LoginSession {
  private state: SessionState
  private readonly listeners = new Set<() => void>()
  private run = 0
  private current: DXCUserInteraction | undefined
  private prompted = false
  private autoEmailAnswered = false
  private userCancelled = false
  private prepareError: string | null = null
  private recordsAppeared = false
  private subscription: { unsubscribe(): void } | null = null
  private readonly prepare: (opts: { silent: boolean }) => Promise<void>
  private readonly abandon: () => void
  private readonly setInProgress: (value: boolean) => void

  private readonly cloud: CloudLike
  private readonly options: SessionOptions

  constructor(cloud: CloudLike, options: SessionOptions) {
    this.cloud = cloud
    this.options = options
    this.state = { phase: 'idle', email: options.fixedEmail ?? '', message: null, cleared: false, resynced: false }
    this.prepare = options.prepareJoin ?? prepareJoin
    this.abandon = options.abandonJoin ?? abandonJoin
    this.setInProgress = options.setInProgress ?? setLoginInProgress
  }

  getState = (): SessionState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private set(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  /** Starts listening to the addon's questions; while attached, App's router leaves them alone. */
  attach(): void {
    if (this.subscription) return
    setActiveSession(this)
    this.subscription = this.cloud.userInteraction.subscribe((i) => this.onInteraction(i))
  }

  /** The page closes: anything still pending is cancelled. */
  detach(): void {
    this.subscription?.unsubscribe()
    this.subscription = null
    if (activeSession === this) activeSession = null
    if (this.current) {
      const i = this.current
      this.current = undefined
      this.userCancelled = true
      i.onCancel()
    }
  }

  private get running(): boolean {
    return ['sending', 'email', 'code', 'alert', 'verifying'].includes(this.state.phase)
  }

  start(email?: string): void {
    const id = ++this.run
    this.current = undefined
    this.prompted = false
    this.autoEmailAnswered = false
    this.userCancelled = false
    this.prepareError = null
    this.recordsAppeared = false
    const address = this.options.fixedEmail ?? (email ?? '').trim()
    this.set({ phase: 'sending', email: address, message: null, resynced: false })
    const hints = this.options.fixedEmail
      ? ({ grant_type: 'otp' } as const) // let the addon refresh the tokens first (an email forces a new code)
      : ({ email: address, grant_type: 'otp' } as const)
    this.cloud.login(hints).then(
      () => {
        if (id === this.run) this.finishOk()
      },
      () => {
        if (id === this.run) this.finishErr()
      },
    )
  }

  private finishOk(): void {
    this.current = undefined
    this.setInProgress(false)
    const resynced = this.options.fixedEmail !== undefined && !this.prompted
    if (resynced) void this.cloud.sync().catch(() => {})
    this.set({ phase: 'done', message: null, resynced })
  }

  private finishErr(): void {
    this.current = undefined
    this.setInProgress(false)
    if (this.recordsAppeared) {
      this.abandon()
      this.set({ phase: 'recordsAppeared', message: null })
      return
    }
    if (this.state.cleared) {
      this.abandon()
      this.set({ phase: 'failed', message: null })
      return
    }
    if (this.prepareError !== null) {
      this.abandon()
      this.set({ phase: 'error', message: this.prepareError })
      return
    }
    if (this.userCancelled) {
      this.set({ phase: 'idle', message: null })
      return
    }
    this.set({ phase: 'error', message: this.state.message ?? GENERIC_ERROR })
  }

  private onInteraction(i: DXCUserInteraction | undefined): void {
    if (i === undefined || i === this.current) return
    if (!this.running) {
      i.onCancel()
      return
    }
    const route = routeInteraction(i)
    if (route === 'cancel') {
      i.onCancel()
      return
    }
    if (route === 'email' && this.options.fixedEmail !== undefined && !this.autoEmailAnswered) {
      this.autoEmailAnswered = true
      i.onSubmit({ email: this.options.fixedEmail })
      return
    }
    this.prompted = true
    this.current = i
    const message = firstAlertText(i.alerts)
    if (route === 'code') this.set({ phase: 'code', message })
    else if (route === 'email') this.set({ phase: 'email', message })
    else this.set({ phase: 'alert', message: message ?? GENERIC_ERROR })
  }

  async submitCode(otp: string): Promise<void> {
    const i = this.current
    if (!i || i.type !== 'otp') return
    this.current = undefined
    this.set({ phase: 'verifying', message: null })
    if (this.options.join && !this.state.cleared) {
      try {
        await this.prepare({ silent: this.options.silentJoin === true })
        this.set({ cleared: true })
      } catch (err) {
        if (err instanceof RecordsAppearedError) this.recordsAppeared = true
        else this.prepareError = '端末内の記録を空にできなかったため、ログインを中止しました。記録はそのまま残っています'
        i.onCancel()
        return
      }
    }
    i.onSubmit({ otp: otp.trim() })
  }

  /** Answers the addon's own email question (shown only after an invalid address or a policy refusal). */
  submitEmail(email: string): void {
    const i = this.current
    if (!i || i.type !== 'email') return
    this.current = undefined
    this.set({ phase: 'sending', email: email.trim(), message: null })
    i.onSubmit({ email: email.trim() })
  }

  acknowledgeAlert(): void {
    const i = this.current
    if (!i || i.type !== 'message-alert') return
    this.current = undefined
    this.set({ phase: 'sending' })
    i.onSubmit({})
  }

  /** Cancels a pending question (the page's 戻る / やめる / メールアドレスを変える). */
  cancel(): void {
    const i = this.current
    if (!i) return
    this.current = undefined
    this.userCancelled = true
    i.onCancel()
  }

  /** コードを送り直す: drop the pending code question and ask the addon to send a new code. */
  resend(): void {
    const i = this.current
    if (!i || i.type !== 'otp') return
    this.current = undefined
    this.run++ // the cancelled login's rejection is ignored
    i.onCancel()
    this.start(this.state.email)
  }
}

let activeSession: LoginSession | null = null

function setActiveSession(session: LoginSession): void {
  activeSession = session
}

/** Mounted once (App): the addon's questions asked while no login page is open are cancelled. */
export function useCloudInteractionRouter(): void {
  const interaction = useObservable(db.cloud.userInteraction)
  useEffect(() => {
    if (interaction && activeSession === null) interaction.onCancel()
  }, [interaction])
}

// --- the join -------------------------------------------------------------------

/**
 * Right before the code is sent for 「捨てて合わせる」: pause auto-creation
 * (in memory and with the persistent mark), keep an in-app snapshot of what
 * is about to go, and empty the 7 synced tables. A silent join (no 三択 was
 * shown) is abandoned if records were written in the meantime.
 */
export async function prepareJoin({ silent }: { silent: boolean }): Promise<void> {
  setLoginInProgress(true)
  setJoining()
  const summary = await summarizeLocalRecords()
  if (silent && summary.hasRecords) throw new RecordsAppearedError()
  if (summary.hasRecords) await saveBackup({ download: false })
  await clearSyncedTables()
}

export function abandonJoin(): void {
  clearJoining()
  setLoginInProgress(false)
}

// --- remembered input (iPhone may reload the PWA while the mail app is open) ---

const FLOW_KEY = 'journaling-app.cloudLoginFlow'
const EMAIL_KEY = 'journaling-app.cloudLoginEmail'
/** A remembered flow older than this is dropped. */
export const FLOW_TTL_MS = 30 * 60_000

export interface PendingFlow {
  mode: 'start' | 'relogin'
  join: boolean
  silentJoin: boolean
  backupSaved: boolean
  at: number
}

function store(): Storage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined
  } catch {
    return undefined
  }
}

export function saveFlow(flow: Omit<PendingFlow, 'at'>, now: number = Date.now()): void {
  try {
    store()?.setItem(FLOW_KEY, JSON.stringify({ ...flow, at: now }))
  } catch {
    // ignored
  }
}

export function readFlow(now: number = Date.now()): PendingFlow | null {
  try {
    const raw = store()?.getItem(FLOW_KEY)
    if (!raw) return null
    const f = JSON.parse(raw) as Partial<PendingFlow>
    if (typeof f.at !== 'number' || now - f.at > FLOW_TTL_MS || now < f.at) return null
    if (f.mode !== 'start' && f.mode !== 'relogin') return null
    return {
      mode: f.mode,
      join: f.join === true,
      silentJoin: f.silentJoin === true,
      backupSaved: f.backupSaved === true,
      at: f.at,
    }
  } catch {
    return null
  }
}

export function clearFlow(): void {
  try {
    store()?.removeItem(FLOW_KEY)
  } catch {
    // ignored
  }
}

export function rememberedEmail(): string {
  try {
    return store()?.getItem(EMAIL_KEY) ?? ''
  } catch {
    return ''
  }
}

export function rememberEmail(email: string): void {
  try {
    store()?.setItem(EMAIL_KEY, email.trim())
  } catch {
    // ignored
  }
}

// --- logout -------------------------------------------------------------------------

/** Changes recorded but not yet sent: the addon's own logout counts them the same way. */
export async function countPendingChanges(): Promise<number> {
  if (!hasCloudUrl()) return 0
  const names = new Set(EXPORT_TABLE_NAMES.map((n) => `$${n}_mutations`))
  const tables = db.tables.filter((t) => names.has(t.name))
  const counts = await Promise.all(tables.map((t) => t.count()))
  return counts.reduce((a, b) => a + b, 0)
}

export type LogoutResult = 'done' | 'pending' | 'exportFailed' | 'failed'

/** The addon waits for a sync after wiping; stop waiting after this. */
export const LOGOUT_WAIT_MS = 15_000

export async function logout({ exportFirst }: { exportFirst: boolean }): Promise<LogoutResult> {
  if ((await countPendingChanges()) > 0) return 'pending'
  if (exportFirst) {
    try {
      await downloadDataExport()
    } catch {
      return 'exportFailed'
    }
  }
  let cancelledForPending = false
  await Promise.race([
    db.cloud.logout().catch((err: unknown) => {
      // A change slipped in after the check: the addon asked for confirmation
      // (cancelled by the router/session) and refused.
      if (String((err as Error)?.message ?? err).includes('unsynced')) cancelledForPending = true
    }),
    new Promise((resolve) => setTimeout(resolve, LOGOUT_WAIT_MS)),
  ])
  if (cancelledForPending) return 'pending'
  if (db.cloud.currentUser.value?.isLoggedIn) return 'failed'
  clearJoining()
  clearLastSynced()
  clearFlow()
  return 'done'
}
