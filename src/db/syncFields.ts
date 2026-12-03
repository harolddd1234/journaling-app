// Properties dexie-cloud-addon adds to every row of a synced table. owner and
// realmId are written on each put/add even when not logged in (value
// 'unauthorized') or when no DB URL is configured; logged in they hold the
// user id, which can be an email address. They are sync bookkeeping, not user
// data: kept out of exports and pre-import backups so the backup file shape
// stays as it was (spec ◎クラウド同期 エクスポート).
export const SYNC_FIELDS = ['owner', 'realmId', '_hasBlobRefs', '$ts'] as const

export function stripSyncFields<T extends object>(row: T): T {
  const out = { ...row } as Record<string, unknown>
  for (const key of SYNC_FIELDS) delete out[key]
  return out as T
}
