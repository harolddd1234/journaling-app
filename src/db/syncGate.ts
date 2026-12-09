import { useSyncExternalStore } from 'react'
import { useObservable } from 'dexie-react-hooks'
import { db } from './schema'

// 自動作成の一時停止 (クラウド同期 段階③, spec 更新履歴 2026-12-02「段階③の決定」).
// Right after login, until this device has received the cloud's data once,
// rows the app writes on its own (empty habit slots, the daily message's
// appSettings fields) would go to the cloud and overwrite/duplicate the other
// device's. Without a DB URL (as shipped so far) nothing is paused.

/** localStorage mark set by 「捨てて合わせる」 (stage ④) until the first pull lands. Value: JSON { at: ms }. */
export const JOINING_KEY = 'journaling-app.cloudJoining'

export interface JoiningMark {
  /** When the mark was set (ms). 0 for a mark of unknown age. */
  at: number
}

export interface GateInput {
  hasUrl: boolean
  user: { userId?: string; isLoggedIn?: boolean; isLoading?: boolean } | undefined
  /** persistedSyncState.realms: users/realms this device has completed a sync for. */
  syncedRealms: readonly string[] | undefined
  /** A join is pending (the mark is set) or a login is in progress. */
  joining: boolean
}

/**
 * Paused when a DB URL is set and: the login state is still loading, a
 * 「捨てて合わせる」 join is pending, or a user is logged in whose data this
 * device hasn't synced yet. serverRevision/initiallySynced can't be used:
 * with a URL the addon completes a first sync even before login, so they are
 * already set when the user logs in. `realms` gains the user id only after a
 * sync as that user (the addon itself checks it the same way).
 */
export function isAutoCreatePaused({ hasUrl, user, syncedRealms, joining }: GateInput): boolean {
  if (!hasUrl) return false
  if (joining) return true
  if (user === undefined || user.isLoading) return true
  if (!user.isLoggedIn || !user.userId) return false
  return !(syncedRealms ?? []).includes(user.userId)
}

export function hasCloudUrl(): boolean {
  return Boolean(db.cloud.options?.databaseUrl)
}

/** A DB URL is set and a user is logged in (rows written now are synced). */
export function isCloudLoggedIn(): boolean {
  return hasCloudUrl() && db.cloud.currentUser.value?.isLoggedIn === true
}

// --- the joining mark and the in-memory "login in progress" flag ---------

const listeners = new Set<() => void>()
function notify(): void {
  for (const l of listeners) l()
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined
  } catch {
    return undefined
  }
}

export function readJoiningMark(): JoiningMark | null {
  let raw: string | null = null
  try {
    raw = storage()?.getItem(JOINING_KEY) ?? null
  } catch {
    return null
  }
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    const at = (parsed as { at?: unknown } | null)?.at
    if (typeof at === 'number' && Number.isFinite(at)) return { at }
  } catch {
    // fall through: a mark in an unknown form still counts, as an old one
  }
  return { at: 0 }
}

export function setJoining(now: number = Date.now()): void {
  try {
    storage()?.setItem(JOINING_KEY, JSON.stringify({ at: now }))
  } catch {
    // Storage unavailable: the in-memory login flag still pauses this session.
  }
  notify()
}

export function clearJoining(): void {
  try {
    storage()?.removeItem(JOINING_KEY)
  } catch {
    // ignored
  }
  notify()
}

let loginInProgress = false

/** Set from sending the code until login() settles (stage ④b). Also pauses auto-creation. */
export function setLoginInProgress(value: boolean): void {
  if (loginInProgress === value) return
  loginInProgress = value
  notify()
}

export function isLoginInProgress(): boolean {
  return loginInProgress
}

/** Synchronous: safe to call inside a Dexie transaction. */
function readJoining(): boolean {
  return loginInProgress || readJoiningMark() !== null
}

/**
 * For writers of auto-created rows, checked again inside their write
 * transaction: the async gate check runs before it, and a join can start in
 * between (the tables are cleared right before the code is sent).
 */
export function joiningBlocksWrites(): boolean {
  return hasCloudUrl() && readJoining()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  // Another tab setting/clearing the mark.
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === JOINING_KEY) listener()
  }
  const target = typeof window !== 'undefined' ? window : undefined
  target?.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    target?.removeEventListener('storage', onStorage)
  }
}

/** Re-renders when the joining mark or the login-in-progress flag changes. */
export function useJoining(): boolean {
  return useSyncExternalStore(subscribe, readJoining, () => false)
}

// --- the gate --------------------------------------------------------------

/** For data functions: reads the state after the DB is open (before that the observables hold initial values). */
export async function checkAutoCreatePaused(): Promise<boolean> {
  if (!hasCloudUrl()) return false
  await db.open()
  return isAutoCreatePaused({
    hasUrl: true,
    user: db.cloud.currentUser.value,
    syncedRealms: db.cloud.persistedSyncState.value?.realms,
    joining: readJoining(),
  })
}

/** For components: re-renders when the login, sync or joining state changes. */
export function useAutoCreatePaused(): boolean {
  const user = useObservable(db.cloud.currentUser)
  const persisted = useObservable(db.cloud.persistedSyncState)
  const joining = useJoining()
  return isAutoCreatePaused({
    hasUrl: hasCloudUrl(),
    user,
    syncedRealms: persisted?.realms,
    joining,
  })
}
