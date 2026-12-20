// ポートフォリオ用のデモ版 (2026-12-20): puts the fictional data in when the
// demo DB is created. Loaded by main.tsx only in the demo build.
import type Dexie from 'dexie'
import { EXPORT_TABLE_NAMES } from '@/db/export'
import { todayStr } from '@/lib/date'
import { DEMO_SEEDED_ON_KEY, LOCAL_STORAGE_PREFIX } from '@/lib/demo'
import { buildDemoData } from './demoData'

/**
 * Registers the seeding on 'populate': it runs once, when the DB is first
 * created, inside the same transaction that creates it. So "already seeded"
 * is simply "the DB exists" (no flag that a second tab or a failure halfway
 * could leave out of step). Must be called before the DB opens.
 */
export function installDemoSeed(db: Dexie, today: () => string = todayStr): void {
  db.on('populate', (tx) => {
    const date = today()
    let data
    try {
      data = buildDemoData(date)
    } catch (err) {
      // Start empty rather than leave the app stuck on 読み込み中.
      console.error('[demo] could not build the demo data', err)
      return
    }
    for (const name of EXPORT_TABLE_NAMES) {
      // A caught failure doesn't abort the transaction: the other tables still go in.
      tx.table(name)
        .bulkAdd(data[name])
        .catch((err: unknown) => console.error(`[demo] could not add ${name}`, err))
    }
    try {
      localStorage.setItem(DEMO_SEEDED_ON_KEY, date)
    } catch {
      // Private mode etc.: only the "data is old" hint is lost.
    }
  })
}

/** ［入れ直す］: drop the DB and this app's local keys, then start over (seeds again). */
export async function resetDemo(db: Dexie): Promise<void> {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(LOCAL_STORAGE_PREFIX)) localStorage.removeItem(key)
    }
  } catch {
    // Ignore: the DB is what matters.
  }
  // Other tabs get 'versionchange' and reload (main.tsx).
  await db.delete()
  window.location.reload()
}

export function readSeededOn(): string | null {
  try {
    return localStorage.getItem(DEMO_SEEDED_ON_KEY)
  } catch {
    return null
  }
}
