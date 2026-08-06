import { useEffect, useState } from 'react'
import { ensureHabitsSeeded } from '@/db/habits'
import { getDailyPage } from '@/db/dailyPages'
import { currentMonthId, todayStr } from '@/lib/date'
import { SoftReminderBanner } from '@/components/SoftReminderBanner'
import { MonthlyPage } from '@/features/monthly/MonthlyPage'
import { DailyPage } from '@/features/daily/DailyPage'
import { HabitSettingsForm } from '@/features/settings/HabitSettingsForm'

type View = 'monthly' | 'daily' | 'settings'

function App() {
  const [view, setView] = useState<View>('monthly')
  const [monthId, setMonthId] = useState(currentMonthId())
  const [date, setDate] = useState(todayStr())
  const [initialized, setInitialized] = useState(false)

  useEffect(() => {
    void ensureHabitsSeeded()
  }, [])

  // First launch only: if today has no highlight yet, open straight into
  // writing it instead of landing on the monthly overview.
  useEffect(() => {
    void getDailyPage(todayStr()).then((existing) => {
      const todayRecorded = (existing?.highlight ?? '').trim() !== ''
      if (!todayRecorded) {
        setDate(todayStr())
        setView('daily')
      }
      setInitialized(true)
    })
  }, [])

  if (!initialized) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  return (
    <div className="mx-auto min-h-svh max-w-md">
      <SoftReminderBanner
        onOpenDaily={() => {
          setDate(todayStr())
          setView('daily')
        }}
      />

      {view === 'monthly' && (
        <MonthlyPage
          monthId={monthId}
          onChangeMonth={setMonthId}
          onOpenSettings={() => setView('settings')}
          onOpenDaily={() => {
            setDate(todayStr())
            setView('daily')
          }}
        />
      )}

      {view === 'daily' && (
        <DailyPage date={date} onChangeDate={setDate} onOpenMonthly={() => setView('monthly')} />
      )}

      {view === 'settings' && <HabitSettingsForm onBack={() => setView('monthly')} />}
    </div>
  )
}

export default App
