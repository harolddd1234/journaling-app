import { useLiveQuery } from 'dexie-react-hooks'
import { getPvtSessions } from '@/db/pvtSessions'
import { useReceivingTable } from '@/db/initialPull'
import type { PvtSessionRecord } from '@/db/types'

/** For the result screen and the list: every session, newest first. */
export function usePvtSessions(): { sessions: PvtSessionRecord[] | undefined; receiving: boolean } {
  const sessions = useLiveQuery(() => getPvtSessions(), [])
  const receiving = useReceivingTable('pvtSessions', sessions?.length)
  return { sessions, receiving }
}
