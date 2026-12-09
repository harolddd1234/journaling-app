import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useObservable } from 'dexie-react-hooks'
import type { SyncState } from 'dexie-cloud-addon'
import { db } from './schema'
import {
  clearJoining,
  hasCloudUrl,
  isLoginInProgress,
  readJoiningMark,
  useAutoCreatePaused,
  useJoining,
  type JoiningMark,
} from './syncGate'

// 同期状態の表示まわり (クラウド同期 段階④, spec 更新履歴「段階④の決定」).
// Pure rules first (unit-tested), then the hooks that feed them.

type SyncPhase = SyncState['phase']
type PersistedState = NonNullable<typeof db.cloud.persistedSyncState.value>

/** How long the stopped state must last before the banner shows. */
export const STOPPED_BANNER_DELAY_MS = 30_000
/** A joining mark older than this, found at startup while logged out, is stale. */
export const STALE_JOINING_MS = 10 * 60_000

const LAST_SYNCED_KEY = 'journaling-app.cloudLastSyncedAt'

export interface StoppedInput {
  hasUrl: boolean
  user: { isLoggedIn?: boolean; license?: { status?: string } } | undefined
  syncState: Pick<SyncState, 'phase' | 'license'> | undefined
  online: boolean
}

/**
 * Sync has stopped (login expired, server error, licence) - as opposed to the
 * device simply being offline, which is normal on a phone and never shown.
 * An expired licence makes the addon report phase 'offline' with `license`
 * set, so the licence is checked before the offline phase.
 */
export function isSyncStopped({ hasUrl, user, syncState, online }: StoppedInput): boolean {
  if (!hasUrl || !online || !user?.isLoggedIn || !syncState) return false
  const license = syncState.license ?? user.license?.status
  if (license !== undefined && license !== 'ok') return true
  return syncState.phase === 'error'
}

/**
 * Whether the schedule's pattern editing may start. Once this device has been
 * in sync since the page opened, the push/pull of later syncs keep it settled
 * (no flicker each time the other device writes); an error or going offline
 * unsettles it, and so does the auto-create pause.
 */
export function nextSyncSettled(prev: boolean, phase: SyncPhase | undefined, paused: boolean): boolean {
  if (paused) return false
  if (phase === 'in-sync') return true
  if (phase === 'pushing' || phase === 'pulling') return prev
  return false
}

export interface ClearJoiningInput {
  mark: JoiningMark | null
  user: { userId?: string; isLoggedIn?: boolean; isLoading?: boolean } | undefined
  syncedRealms: readonly string[] | undefined
  loginInProgress: boolean
  /** True only for the first check after the login state has loaded. */
  atStartup: boolean
  now: number
}

/**
 * The joining mark is removed (1) once the first pull as the logged-in user
 * has completed, or (2) at startup only, when it is old and nobody is logged
 * in (the app died between sending the code and finishing the login).
 * Never during a login: the user reads as logged out until the very end,
 * and lifting the pause then would upload empty habit slots.
 */
export function shouldClearJoining({
  mark,
  user,
  syncedRealms,
  loginInProgress,
  atStartup,
  now,
}: ClearJoiningInput): boolean {
  if (mark === null || loginInProgress) return false
  if (user?.isLoggedIn && user.userId && (syncedRealms ?? []).includes(user.userId)) return true
  return atStartup && user !== undefined && !user.isLoading && !user.isLoggedIn && now - mark.at >= STALE_JOINING_MS
}

/** The time of the last successful sync, or undefined (the addon also stamps failed ones, with `error`). */
export function successfulSyncTime(persisted: Pick<PersistedState, 'timestamp' | 'error'> | undefined): Date | undefined {
  if (!persisted?.timestamp || persisted.error) return undefined
  const t = new Date(persisted.timestamp)
  return Number.isNaN(t.getTime()) ? undefined : t
}

/** 「今日 14:32」 / 「12月6日 14:32」 */
export function formatLastSynced(at: Date, now: Date = new Date()): string {
  const hm = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
  const sameDay =
    at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate()
  return sameDay ? `今日 ${hm}` : `${at.getMonth() + 1}月${at.getDate()}日 ${hm}`
}

/**
 * Why the schedule's pattern editing is held back, or null when it may start.
 * Logged in, an unsynced device could freeze past days with a stale ideal
 * (spec 画面まわり③).
 */
export function patternEditBlockReason(status: Pick<CloudStatus, 'loggedIn' | 'settled' | 'online'>): string | null {
  if (!status.loggedIn || status.settled) return null
  return status.online ? '他の端末の変更を受け取るまで、編集はお待ちください' : 'ネットにつながると編集できます'
}

// --- hooks -----------------------------------------------------------------

function subscribeOnline(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}

function readOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, readOnline, () => true)
}

/** After a logout: the next login starts without a stale time. */
export function clearLastSynced(): void {
  try {
    localStorage.removeItem(LAST_SYNCED_KEY)
  } catch {
    // ignored
  }
}

function readStoredLastSynced(): Date | undefined {
  try {
    const raw = localStorage.getItem(LAST_SYNCED_KEY)
    if (!raw) return undefined
    const t = new Date(raw)
    return Number.isNaN(t.getTime()) ? undefined : t
  } catch {
    return undefined
  }
}

export interface CloudStatus {
  /** A DB URL is configured (sync is possible at all). */
  hasUrl: boolean
  loggedIn: boolean
  email: string | undefined
  online: boolean
  phase: SyncPhase | undefined
  /** Sync has stopped right now (the banner waits STOPPED_BANNER_DELAY_MS). */
  stopped: boolean
  /** Pattern editing may start (see nextSyncSettled). */
  settled: boolean
  lastSyncedAt: Date | undefined
}

export function useCloudStatus(): CloudStatus {
  const hasUrl = hasCloudUrl()
  const user = useObservable(db.cloud.currentUser)
  const syncState = useObservable(db.cloud.syncState)
  const persisted = useObservable(db.cloud.persistedSyncState)
  const online = useOnline()
  const paused = useAutoCreatePaused()
  const phase = syncState?.phase

  const [settled, setSettled] = useState(() => nextSyncSettled(false, phase, paused))
  useEffect(() => {
    setSettled((prev) => nextSyncSettled(prev, phase, paused))
  }, [phase, paused])

  // Remember the last *successful* sync: a failed one also updates the
  // addon's timestamp (and sets `error`), which would hide the last good time.
  const [lastSyncedAt, setLastSyncedAt] = useState(readStoredLastSynced)
  const okTime = successfulSyncTime(persisted)?.getTime()
  useEffect(() => {
    if (okTime === undefined) return
    try {
      localStorage.setItem(LAST_SYNCED_KEY, new Date(okTime).toISOString())
    } catch {
      // ignored: shown from memory this session
    }
    setLastSyncedAt(new Date(okTime))
  }, [okTime])

  const loggedIn = hasUrl && user?.isLoggedIn === true
  return {
    hasUrl,
    loggedIn,
    email: loggedIn ? user?.email : undefined,
    online,
    phase,
    stopped: isSyncStopped({ hasUrl, user, syncState, online }),
    settled: !loggedIn || settled,
    lastSyncedAt,
  }
}

/** True once `active` has held for `delayMs`; false as soon as it stops. */
export function useHeldFor(active: boolean, delayMs: number): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!active) {
      setHeld(false)
      return
    }
    const id = setTimeout(() => setHeld(true), delayMs)
    return () => clearTimeout(id)
  }, [active, delayMs])
  return active && held
}

/** Mounted once (App): removes the joining mark by the rules of shouldClearJoining. */
export function useJoiningCleanup(): void {
  const user = useObservable(db.cloud.currentUser)
  const persisted = useObservable(db.cloud.persistedSyncState)
  const joining = useJoining()
  const startupChecked = useRef(false)
  useEffect(() => {
    if (!hasCloudUrl()) return
    const loaded = user !== undefined && !user.isLoading
    const atStartup = loaded && !startupChecked.current
    if (loaded) startupChecked.current = true
    const clear = shouldClearJoining({
      mark: readJoiningMark(),
      user,
      syncedRealms: persisted?.realms,
      loginInProgress: isLoginInProgress(),
      atStartup,
      now: Date.now(),
    })
    if (clear) clearJoining()
  }, [user, persisted, joining])
}
