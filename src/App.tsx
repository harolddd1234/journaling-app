import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ensureHabitsSeeded } from '@/db/habits'
import { getAppSettings, shouldPromptWeeklyExport } from '@/db/appSettings'
import { getDailyPage } from '@/db/dailyPages'
import { currentMonthId, todayStr } from '@/lib/date'
import { SoftReminderBanner } from '@/components/SoftReminderBanner'
import { ExportReminderModal } from '@/components/ExportReminderModal'
import { MonthlyPage } from '@/features/monthly/MonthlyPage'
import { DailyPage } from '@/features/daily/DailyPage'
import { HabitSettingsForm } from '@/features/settings/HabitSettingsForm'
import { AppSettingsForm } from '@/features/settings/AppSettingsForm'
import { ImportDataView } from '@/features/importData/ImportDataView'
import { GoalDetailPage } from '@/features/monthly/GoalDetailPage'

type View = 'monthly' | 'daily' | 'settings' | 'appSettings' | 'import' | 'goalDetail'

interface GoalDetailTarget {
  monthId: string
  goalId: string
}

function App() {
  const [view, setView] = useState<View>('monthly')
  const [monthId, setMonthId] = useState(currentMonthId())
  const [date, setDate] = useState(todayStr())
  const [goalDetailTarget, setGoalDetailTarget] = useState<GoalDetailTarget | null>(null)
  const [initialized, setInitialized] = useState(false)

  const appSettings = useLiveQuery(() => getAppSettings(), [])

  // Seeding is centralized here (rather than also in HabitSettingsForm) so a
  // navigation to that screen before this effect resolves can't seed slots
  // with a stale default limit and then immediately re-seed with the real one.
  useEffect(() => {
    if (appSettings === undefined) return
    void ensureHabitsSeeded(appSettings.habitTrackerLimit)
  }, [appSettings])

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
      {/* 月次ページ表示中に限定する(2026-10-05)。起動直後は今日未記録だと
          日次ページへ直行するため、月曜に書き忘れを入力してから月次ページへ
          戻ったタイミングで出し、書き足し分を含めてエクスポートさせる。
          showModal()中は背後がinertでviewは変わらないが、仮に表示中にviewが
          外れた場合もclose()→onCloseで表示済み扱いになる点に注意。 */}
      <ExportReminderModal
        open={view === 'monthly' && appSettings !== undefined && shouldPromptWeeklyExport(appSettings)}
      />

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
          onOpenAppSettings={() => setView('appSettings')}
          onOpenDaily={() => {
            setDate(todayStr())
            setView('daily')
          }}
          onOpenDailyDate={(d) => {
            setDate(d)
            setView('daily')
          }}
          onOpenGoalDetail={(goalId) => {
            setGoalDetailTarget({ monthId, goalId })
            setView('goalDetail')
          }}
        />
      )}

      {view === 'daily' && (
        <DailyPage date={date} onChangeDate={setDate} onOpenMonthly={() => setView('monthly')} />
      )}

      {view === 'settings' && (
        <HabitSettingsForm onBack={() => setView('monthly')} onOpenAppSettings={() => setView('appSettings')} />
      )}

      {view === 'appSettings' && (
        <AppSettingsForm onBack={() => setView('monthly')} onOpenImport={() => setView('import')} />
      )}

      {view === 'import' && <ImportDataView onBack={() => setView('appSettings')} />}

      {view === 'goalDetail' && goalDetailTarget && (
        <GoalDetailPage
          monthId={goalDetailTarget.monthId}
          goalId={goalDetailTarget.goalId}
          onBack={() => setView('monthly')}
        />
      )}
    </div>
  )
}

export default App
