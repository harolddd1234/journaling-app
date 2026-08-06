import { useEffect, useState } from 'react'
import { ensureHabitsSeeded } from '@/db/habits'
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

  useEffect(() => {
    void ensureHabitsSeeded()
  }, [])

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
          onOpenDaily={() => setView('daily')}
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
