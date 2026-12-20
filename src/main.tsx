import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { db } from './db/schema'
import { installCloudRecovery } from './db/cloudRecovery'
import { installInitialPull } from './db/initialPull'

// Another tab (or a freshly updated PWA) is upgrading the DB to a newer
// version. Dexie 4's default would close and silently reopen this connection,
// leaving this old code running against the new data shape. Reload instead:
// returning false keeps the connection open until the reload, so the
// pagehide flush of the daily page can still write (the upgrade waits).
db.on('versionchange', () => {
  window.location.reload()
  return false
})

function start() {
  // Restarts sync if this device's first sync failed (段階④). No-op without a DB URL.
  installCloudRecovery()
  // Asks the server once per start, so a table added in a new version arrives
  // without waiting for the next write (読書メモ, 2026-12-14). No-op without a DB URL.
  installInitialPull()

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

// ポートフォリオ用のデモ版 (2026-12-20): the fictional data goes in while the DB
// is created, and the DB is open before the first render, so the app's own
// start-up writes (habit slots, today's message) see the seeded rows. The
// branch (and src/demo) is dropped from the production build.
async function prepareDemo() {
  try {
    const { installDemoSeed } = await import('./demo/install')
    installDemoSeed(db)
    await db.open()
  } catch (err) {
    console.error('[demo] start-up failed', err)
  }
}

if (__DEMO__) {
  void prepareDemo().then(start)
} else {
  start()
}
