import { db } from './schema'
import { hasCloudUrl, isLoginInProgress } from './syncGate'
import { requestPull } from './initialPull'

// 最初の同期の再開 (クラウド同期 段階④, spec 更新履歴「段階④の決定」).
// When a device's first sync fails (offline at launch, server down), the addon
// starts nothing else for the rest of that run: no background sync, no sync
// after a login, and db.cloud.sync() doesn't revive it (checked in the addon
// source). The same happens when a reload interrupts the first pull as a
// newly logged-in user. Closing and reopening the DB re-runs the addon's
// startup. Done when the device comes back online or to the front, and never
// while the daily page has unsaved input in flight.

type BusyCheck = () => boolean
const busyChecks = new Set<BusyCheck>()

/** For pages with pending saves (the daily page): while any check is true, no reopen. */
export function registerSaveBusyCheck(check: BusyCheck): () => void {
  busyChecks.add(check)
  return () => {
    busyChecks.delete(check)
  }
}

export interface RestartInput {
  hasUrl: boolean
  online: boolean
  initiallySynced: boolean | undefined
  syncedRealms: readonly string[] | undefined
  user: { userId?: string; isLoggedIn?: boolean } | undefined
  phase: string | undefined
}

/**
 * The first sync (anonymous, or as the logged-in user) hasn't completed and
 * nothing is running: the addon reports an error, or still 'offline' after
 * the device came back (it would have moved on by itself if sync were alive).
 */
export function needsSyncRestart({ hasUrl, online, initiallySynced, syncedRealms, user, phase }: RestartInput): boolean {
  if (!hasUrl || !online) return false
  if (phase !== 'error' && phase !== 'offline') return false
  if (!initiallySynced) return true
  return Boolean(user?.isLoggedIn && user.userId && !(syncedRealms ?? []).includes(user.userId))
}

/** Give the addon a moment to resume on its own after coming online. */
const SETTLE_MS = 3000

let restarting = false

async function maybeRestart(): Promise<void> {
  if (restarting || isLoginInProgress()) return
  if ([...busyChecks].some((check) => check())) return
  const persisted = db.cloud.persistedSyncState.value
  const restart = needsSyncRestart({
    hasUrl: hasCloudUrl(),
    online: typeof navigator === 'undefined' || navigator.onLine !== false,
    initiallySynced: persisted?.initiallySynced,
    syncedRealms: persisted?.realms,
    user: db.cloud.currentUser.value,
    phase: db.cloud.syncState.value?.phase,
  })
  if (!restart) return
  restarting = true
  try {
    db.close({ disableAutoOpen: false })
    await db.open()
    // The reopened addon only pushes on start, like a fresh launch.
    void requestPull()
  } catch {
    // Next trigger tries again.
  } finally {
    restarting = false
  }
}

let installed = false

/** Called once from main.tsx. No-op without a DB URL. */
export function installCloudRecovery(): void {
  if (installed || !hasCloudUrl() || typeof window === 'undefined') return
  installed = true
  window.addEventListener('online', () => {
    setTimeout(() => void maybeRestart(), SETTLE_MS)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') setTimeout(() => void maybeRestart(), SETTLE_MS)
  })
}
