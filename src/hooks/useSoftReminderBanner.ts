import { useEffect, useState } from 'react'
import { getDaysSinceLastHighlight } from '@/db/dailyPages'
import { todayStr } from '@/lib/date'
import { REMINDER_THRESHOLD_DAYS } from '@/lib/constants'

export function useSoftReminderBanner() {
  const [visible, setVisible] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    async function check() {
      const days = await getDaysSinceLastHighlight(todayStr())
      setVisible(days !== null && days >= REMINDER_THRESHOLD_DAYS)
    }

    void check()

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void check()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])

  return {
    visible: visible && !dismissed,
    dismiss: () => setDismissed(true),
  }
}
