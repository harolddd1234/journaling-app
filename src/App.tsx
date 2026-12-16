import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ensureHabitsSeeded } from '@/db/habits'
import { getAppSettings, shouldPromptWeeklyExport } from '@/db/appSettings'
import { getDailyPage } from '@/db/dailyPages'
import { useAutoCreatePaused } from '@/db/syncGate'
import { useJoiningCleanup } from '@/db/cloudStatus'
import { SyncStoppedBanner } from '@/components/SyncStoppedBanner'
import { readFlow, useCloudInteractionRouter, type PendingFlow } from '@/db/cloudLogin'
import { hasCloudUrl } from '@/db/syncGate'
import { CloudLoginPage } from '@/features/cloud/CloudLoginPage'
import { currentMonthId, todayStr } from '@/lib/date'
import { SoftReminderBanner } from '@/components/SoftReminderBanner'
import { ExportReminderModal } from '@/components/ExportReminderModal'
import { MonthlyPage } from '@/features/monthly/MonthlyPage'
import { DailyPage } from '@/features/daily/DailyPage'
import { HabitSettingsForm } from '@/features/settings/HabitSettingsForm'
import { AppSettingsForm } from '@/features/settings/AppSettingsForm'
import { ImportDataView } from '@/features/importData/ImportDataView'
import { GoalDetailPage } from '@/features/monthly/GoalDetailPage'
import { ScheduleDayPage } from '@/features/schedule/ScheduleDayPage'
import { PatternListPage } from '@/features/schedule/PatternListPage'
import { PatternEditPage } from '@/features/schedule/PatternEditPage'
import { ReadingNotesPage, type ReadingTab } from '@/features/reading/ReadingNotesPage'
import { ReadingNoteEditPage } from '@/features/reading/ReadingNoteEditPage'
import type { ReadingSort } from '@/lib/readingNotes'
import { scheduleToday } from '@/lib/schedule'
import { recoverPvtDraft } from '@/db/pvtSessions'
import { PvtPage } from '@/features/pvt/PvtPage'
import { PvtListPage } from '@/features/pvt/PvtListPage'
import { PvtPromptBanner, PvtPromptModal } from '@/features/pvt/PvtPrompt'
import { usePvtPrompt } from '@/features/pvt/usePvtPrompt'
import { pvtMaxStimuliOf } from '@/lib/pvt'

type View =
  | 'monthly'
  | 'daily'
  | 'settings'
  | 'appSettings'
  | 'import'
  | 'goalDetail'
  | 'schedule'
  | 'patternList'
  | 'patternEdit'
  | 'cloudLogin'
  | 'reading'
  | 'readingEdit'
  | 'pvt'
  | 'pvtList'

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
  // 理想と現状のスケジュール (2026-11-17). scheduleDate uses the 5:00 day
  // boundary; scheduleReturn is where its 戻る goes back to.
  const [scheduleDate, setScheduleDate] = useState(scheduleToday())
  const [scheduleReturn, setScheduleReturn] = useState<'monthly' | 'daily'>('monthly')
  const [patternId, setPatternId] = useState<string | null>(null)
  // 同期のログイン画面 (段階④b). loginResume: a flow remembered across a reload.
  const [loginMode, setLoginMode] = useState<'start' | 'relogin'>('start')
  const [loginResume, setLoginResume] = useState<PendingFlow | null>(null)
  // 読書メモ (2026-12-14). Tab, sort and scroll survive the trip to a note and
  // back, but only while the app is open (a reload starts at 更新順).
  const [readingTab, setReadingTab] = useState<ReadingTab>('list')
  const [readingSort, setReadingSort] = useState<ReadingSort>('updated')
  const [readingScrollY, setReadingScrollY] = useState(0)
  const [readingNoteId, setReadingNoteId] = useState<string | null>(null)
  // 反応時間テスト (2026-12-16): where its 戻る / 閉じる goes back to.
  const [pvtReturn, setPvtReturn] = useState<'monthly' | 'daily'>('monthly')

  function openLogin(mode: 'start' | 'relogin') {
    setLoginMode(mode)
    setLoginResume(null)
    setView('cloudLogin')
  }

  function openSchedule(from: 'monthly' | 'daily', dailyDate?: string) {
    // From the daily page's *today* (0:00 boundary) open the schedule's today
    // (5:00 boundary): at 1:00 those differ and the calendar date would be a
    // future schedule day where actuals can't be entered.
    setScheduleDate(dailyDate === undefined || dailyDate === todayStr() ? scheduleToday() : dailyDate)
    setScheduleReturn(from)
    setView('schedule')
  }

  function openPvt(from: 'monthly' | 'daily') {
    setPvtReturn(from)
    window.scrollTo(0, 0)
    setView('pvt')
  }

  const appSettings = useLiveQuery(() => getAppSettings(), [])

  // Seeding is centralized here (rather than also in HabitSettingsForm) so a
  // navigation to that screen before this effect resolves can't seed slots
  // with a stale default limit and then immediately re-seed with the real one.
  // Paused right after login until this device has the cloud's habits (spec
  // 段階③), then runs once the gate opens.
  const autoCreatePaused = useAutoCreatePaused()
  // Removes the 「捨てて合わせる」 joining mark once it has done its job (段階④).
  useJoiningCleanup()
  // The addon's login questions asked while no login page is open are cancelled.
  useCloudInteractionRouter()
  useEffect(() => {
    if (appSettings === undefined || autoCreatePaused) return
    void ensureHabitsSeeded(appSettings.habitTrackerLimit)
  }, [appSettings, autoCreatePaused])

  // A reaction test cut off before its save (iOS froze the page) is saved as
  // aborted from its localStorage draft (2026-12-16).
  useEffect(() => {
    void recoverPvtDraft()
  }, [])
  const pvtSlot = usePvtPrompt(appSettings, autoCreatePaused)
  const pvtCount = pvtMaxStimuliOf(appSettings?.pvtMaxStimuli)
  const exportPromptOpen =
    view === 'monthly' && appSettings !== undefined && !autoCreatePaused && shouldPromptWeeklyExport(appSettings)

  // First launch only: if today has no highlight yet, open straight into
  // writing it instead of landing on the monthly overview.
  useEffect(() => {
    void getDailyPage(todayStr()).then((existing) => {
      const todayRecorded = (existing?.highlight ?? '').trim() !== ''
      if (!todayRecorded) {
        setDate(todayStr())
        setView('daily')
      }
      // A login interrupted by a reload (iPhone PWA while the mail app was
      // open) reopens the login page, at the email step (段階④b).
      const flow = hasCloudUrl() ? readFlow() : null
      if (flow) {
        setLoginMode(flow.mode)
        setLoginResume(flow)
        setView('cloudLogin')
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
      <ExportReminderModal open={exportPromptOpen} />

      {/* 反応テストの促し (2026-12-16): one dialog at a time, the export first. */}
      <PvtPromptModal
        slot={view === 'monthly' && !exportPromptOpen ? pvtSlot : null}
        count={pvtCount}
        onTake={() => openPvt('monthly')}
      />

      {/* 同期が止まったときの帯 (段階④)。ログイン画面では出さない。 */}
      {view !== 'cloudLogin' && <SyncStoppedBanner onRelogin={() => openLogin('relogin')} />}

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
          onOpenSchedule={() => openSchedule('monthly')}
          onOpenPvt={() => openPvt('monthly')}
          onOpenReading={() => {
            setReadingTab('list')
            setReadingScrollY(0)
            setView('reading')
          }}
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

      {view === 'daily' && date === todayStr() && (
        <PvtPromptBanner slot={pvtSlot} count={pvtCount} onTake={() => openPvt('daily')} />
      )}

      {view === 'daily' && (
        <DailyPage
          date={date}
          onChangeDate={setDate}
          onOpenMonthly={() => setView('monthly')}
          onOpenSchedule={() => openSchedule('daily', date)}
          onOpenPvt={() => openPvt('daily')}
        />
      )}

      {view === 'settings' && (
        <HabitSettingsForm onBack={() => setView('monthly')} onOpenAppSettings={() => setView('appSettings')} />
      )}

      {view === 'appSettings' && (
        <AppSettingsForm
          onBack={() => setView('monthly')}
          onOpenImport={() => setView('import')}
          onOpenLogin={openLogin}
        />
      )}

      {view === 'import' && <ImportDataView onBack={() => setView('appSettings')} />}

      {view === 'schedule' && (
        <ScheduleDayPage
          date={scheduleDate}
          onChangeDate={setScheduleDate}
          onBack={() => setView(scheduleReturn)}
          onOpenPatterns={() => setView('patternList')}
        />
      )}

      {view === 'patternList' && (
        <PatternListPage
          onBack={() => setView('schedule')}
          onOpenPattern={(id) => {
            setPatternId(id)
            setView('patternEdit')
          }}
        />
      )}

      {view === 'patternEdit' && patternId && (
        <PatternEditPage patternId={patternId} onBack={() => setView('patternList')} />
      )}

      {view === 'cloudLogin' && (
        <CloudLoginPage
          mode={loginMode}
          resume={loginResume}
          onClose={() => setView('appSettings')}
          onDone={() => setView('monthly')}
        />
      )}

      {view === 'reading' && (
        <ReadingNotesPage
          tab={readingTab}
          onChangeTab={setReadingTab}
          sort={readingSort}
          onChangeSort={setReadingSort}
          restoreScrollY={readingScrollY}
          onOpenNote={(id, scrollY) => {
            setReadingNoteId(id)
            setReadingScrollY(scrollY)
            window.scrollTo(0, 0)
            setView('readingEdit')
          }}
          onBack={() => setView('monthly')}
        />
      )}

      {view === 'readingEdit' && (
        <ReadingNoteEditPage key={readingNoteId ?? 'new'} noteId={readingNoteId} onBack={() => setView('reading')} />
      )}

      {view === 'pvt' && <PvtPage onBack={() => setView(pvtReturn)} onOpenList={() => setView('pvtList')} />}

      {view === 'pvtList' && <PvtListPage onBack={() => setView('pvt')} />}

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
