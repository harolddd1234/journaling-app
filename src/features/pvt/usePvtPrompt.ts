import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getRecentPvtSessions } from '@/db/pvtSessions'
import { db } from '@/db/schema'
import { useReceivingTable } from '@/db/initialPull'
import type { AppSettingsRecord, PvtSlot } from '@/db/types'
import { toDateStr } from '@/lib/date'
import { pvtPromptSlot } from '@/lib/pvt'
import { isCoarsePointer } from './pvtDevice'

const TICK_MS = 60_000

/** Re-evaluated when the app comes to the front and once a minute. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const update = () => setNow(new Date())
    const onVisible = () => {
      if (document.visibilityState === 'visible') update()
    }
    const t = window.setInterval(update, TICK_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return now
}

/**
 * The 回 to prompt the reaction test for, or null (spec ◎反応時間テスト 促し).
 * Not while auto-create is paused (first sync after login) nor while the
 * table is still being received (a session taken on the other device would
 * not count yet).
 */
export function usePvtPrompt(appSettings: AppSettingsRecord | undefined, paused: boolean): PvtSlot | null {
  const now = useNow()
  const today = toDateStr(now)
  const sessions = useLiveQuery(() => getRecentPvtSessions(today), [today])
  const total = useLiveQuery(() => db.pvtSessions.count(), [])
  const receiving = useReceivingTable('pvtSessions', total)
  if (appSettings === undefined || sessions === undefined || paused || receiving) return null
  return pvtPromptSlot({
    now,
    enabled: appSettings.pvtPromptEnabled !== false,
    touch: isCoarsePointer(),
    sessions,
    dismissed: appSettings.pvtPromptDismissed,
  })
}
