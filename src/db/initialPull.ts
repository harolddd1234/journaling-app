import { useObservable } from 'dexie-react-hooks'
import { db } from './schema'
import { hasCloudUrl, isLoginInProgress, readJoiningMark } from './syncGate'
import { successfulSyncTime } from './cloudStatus'

// 起動時の受け取り (spec 更新履歴 2026-12-14「◎ 読書メモ」「上げた直後の取りこぼし
// はアプリで防ぐ」). The addon's own startup sync only pushes, and a push with
// nothing to send never asks the server. A table added in a new app version
// (readingNotes, v12) is marked `initiallySynced: false` and the server
// resends it in full only when asked; so after an upgrade the table looked
// empty until the next write. A pull on every start (logged in) asks.

export interface PullInput {
  hasUrl: boolean
  loggedIn: boolean
  loginInProgress: boolean
  joining: boolean
}

/** During a login or a pending 「捨てて合わせる」 join the addon pulls by itself. */
export function shouldPullOnStart({ hasUrl, loggedIn, loginInProgress, joining }: PullInput): boolean {
  return hasUrl && loggedIn && !loginInProgress && !joining
}

/** When this run asked for a pull (ms); undefined if it hasn't. */
let pullRequestedAt: number | undefined

/**
 * After the DB is open (the addon has loaded the login state by then).
 * Fire-and-forget: waiting could hang when the first-sync recovery reopens
 * the DB; offline, the addon retries the pull itself.
 */
export async function requestPull(): Promise<void> {
  if (!hasCloudUrl()) return
  try {
    await db.open()
  } catch {
    return
  }
  const run = shouldPullOnStart({
    hasUrl: true,
    loggedIn: db.cloud.currentUser.value?.isLoggedIn === true,
    loginInProgress: isLoginInProgress(),
    joining: readJoiningMark() !== null,
  })
  if (!run) return
  pullRequestedAt ??= Date.now()
  db.cloud.sync({ purpose: 'pull', wait: false }).catch(() => {
    // ignored: the addon retries on its own
  })
}

let installed = false

/** Called once from main.tsx. No-op without a DB URL. */
export function installInitialPull(): void {
  if (installed || !hasCloudUrl()) return
  installed = true
  void requestPull()
}

export interface ReceivingInput {
  hasUrl: boolean
  loggedIn: boolean
  /** The addon's mark: this table hasn't been received in full yet. */
  initiallySynced: boolean | undefined
  /** A successful sync finished after this run asked for its pull. */
  pulledThisRun: boolean
  count: number
}

/**
 * The empty reading-notes list shows 「受け取っています」 instead of the
 * empty-state text. pulledThisRun keeps the note from sticking for someone
 * who really has no notes, should the server never clear the mark.
 */
export function isReceivingTable({ hasUrl, loggedIn, initiallySynced, pulledThisRun, count }: ReceivingInput): boolean {
  return hasUrl && loggedIn && initiallySynced === false && !pulledThisRun && count === 0
}

/** For the reading-notes screens: re-renders as login and sync state change. */
export function useReceivingTable(table: string, count: number | undefined): boolean {
  const user = useObservable(db.cloud.currentUser)
  const persisted = useObservable(db.cloud.persistedSyncState)
  if (count === undefined) return false
  const okAt = successfulSyncTime(persisted)?.getTime()
  return isReceivingTable({
    hasUrl: hasCloudUrl(),
    loggedIn: user?.isLoggedIn === true,
    // Updated in place by the addon after each sync (applyServerSchema).
    initiallySynced: db.cloud.schema?.[table]?.initiallySynced,
    pulledThisRun: pullRequestedAt !== undefined && okAt !== undefined && okAt >= pullRequestedAt,
    count,
  })
}

export const READING_RECEIVING_NOTE =
  'クラウドから読書メモを受け取っています。受け取りが終わると表示されます（ネットにつながると受け取ります）。'
