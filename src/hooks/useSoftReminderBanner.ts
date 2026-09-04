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
      // days は最終ハイライトからの経過日数。表示日（今日）を1日ぶん差し引いて
      // から比較することで、当日＋前日だけの未記録では出さない（翌日まとめ書き
      // 運用の常時1日ラグを許容する）。
      setVisible(days !== null && days - 1 >= REMINDER_THRESHOLD_DAYS)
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
