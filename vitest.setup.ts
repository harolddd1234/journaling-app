// Gives Dexie a working IndexedDB implementation under Node.
import 'fake-indexeddb/auto'

// dexie-cloud-addon (loaded by src/db/schema.ts) reads these browser globals
// at module load and when a DB opens. Without them its subscriptions throw
// unhandled errors under Node. Stubs only: no test syncs with a server.
const g = globalThis as Record<string, unknown>
if (!g.self) g.self = globalThis
if (!g.addEventListener) {
  const target = new EventTarget()
  g.addEventListener = target.addEventListener.bind(target)
  g.removeEventListener = target.removeEventListener.bind(target)
  g.dispatchEvent = target.dispatchEvent.bind(target)
}
if (!g.document) {
  const doc = new EventTarget() as EventTarget & { visibilityState: string }
  doc.visibilityState = 'visible'
  g.document = doc
}
