import { useObservable } from 'dexie-react-hooks'
import { db } from './schema'

// 自動作成の一時停止 (クラウド同期 段階③, spec 更新履歴 2026-12-02「段階③の決定」).
// Right after login, until this device has received the cloud's data once,
// rows the app writes on its own (empty habit slots, the daily message's
// appSettings fields) would go to the cloud and overwrite/duplicate the other
// device's. Without a DB URL (stage ③'s shipped state) nothing is paused.

/** localStorage flag set by stage ④'s 「捨てて合わせる」 until the first pull lands. */
export const JOINING_KEY = 'journaling-app.cloudJoining'

export interface GateInput {
  hasUrl: boolean
  user: { userId?: string; isLoggedIn?: boolean; isLoading?: boolean } | undefined
  /** persistedSyncState.realms: users/realms this device has completed a sync for. */
  syncedRealms: readonly string[] | undefined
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

function hasUrl(): boolean {
  return Boolean(db.cloud.options?.databaseUrl)
}

/** A DB URL is set and a user is logged in (rows written now are synced). */
export function isCloudLoggedIn(): boolean {
  return hasUrl() && db.cloud.currentUser.value?.isLoggedIn === true
}

function readJoining(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(JOINING_KEY) !== null
  } catch {
    return false
  }
}

/** For data functions: reads the state after the DB is open (before that the observables hold initial values). */
export async function checkAutoCreatePaused(): Promise<boolean> {
  if (!hasUrl()) return false
  await db.open()
  return isAutoCreatePaused({
    hasUrl: true,
    user: db.cloud.currentUser.value,
    syncedRealms: db.cloud.persistedSyncState.value?.realms,
    joining: readJoining(),
  })
}

/** For components: re-renders when the login or sync state changes. */
export function useAutoCreatePaused(): boolean {
  const user = useObservable(db.cloud.currentUser)
  const persisted = useObservable(db.cloud.persistedSyncState)
  return isAutoCreatePaused({
    hasUrl: hasUrl(),
    user,
    syncedRealms: persisted?.realms,
    joining: readJoining(),
  })
}
