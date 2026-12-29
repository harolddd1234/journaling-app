import { lazy, Suspense, useEffect, useState } from 'react'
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
import { demoInitialMonthId, IS_DEMO } from '@/lib/demo'
import { RoughDayPage } from '@/features/rough/RoughDayPage'
import { RecoveryReviewPage, type ReviewTarget } from '@/features/rough/RecoveryReviewPage'
import { RecoveryReviewListPage } from '@/features/rough/RecoveryReviewListPage'
import { useRoughPeriods } from '@/hooks/useRoughPeriods'
import { cardChunksFor } from '@/lib/roughPeriods'

// ポートフォリオ用のデモ版 (2026-12-20): banner + 「このアプリについて」. Only in
// the demo build; the bundler drops this (and its chunk) from production.
const DemoFrame = __DEMO__ ? lazy(() => import('@/demo/DemoFrame')) : null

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
  | 'rough'
  | 'review'
  | 'reviewList'

interface GoalDetailTarget {
  monthId: string
  goalId: string
}

function App() {
  const [view, setView] = useState<View>('monthly')
  // The demo opens on last month early in a month (this month is nearly empty).
  const [monthId, setMonthId] = useState(() => (IS_DEMO ? demoInitialMonthId(todayStr()) : currentMonthId()))
  const [date, setDate] = useState(todayStr())
  const [goalDetailTarget, setGoalDetailTarget] = useState<GoalDetailTarget | null>(null)
  const [initialized, setInitialized] = useState(false)
  // 理想と現状のスケジュール (2026-11-17). scheduleDate uses the 5:00 day
  // boundary. Opened from the monthly page only (the daily page's link was
  // removed 2026-12-16), so its 戻る always goes back there.
  const [scheduleDate, setScheduleDate] = useState(scheduleToday())
  const [patternId, setPatternId] = useState<string | null>(null)
  // Minute at the top of the day view when ［パターン］ was pressed, restored on
  // the way back (2026-12-24). null = opened from the monthly page -> 5:00.
  const [scheduleViewMin, setScheduleViewMin] = useState<number | null>(null)
  // 同期のログイン画面 (段階④b). loginResume: a flow remembered across a reload.
  const [loginMode, setLoginMode] = useState<'start' | 'relogin'>('start')
  const [loginResume, setLoginResume] = useState<PendingFlow | null>(null)
  // 読書メモ (2026-12-14). Tab, sort and scroll survive the trip to a note and
  // back, but only while the app is open (a reload starts at 更新順).
  const [readingTab, setReadingTab] = useState<ReadingTab>('list')
  const [readingSort, setReadingSort] = useState<ReadingSort>('updated')
  const [readingScrollY, setReadingScrollY] = useState(0)
  const [readingNoteId, setReadingNoteId] = useState<string | null>(null)
  // 反応時間テスト (2026-12-16): where its 戻る / 閉じる goes back to. 'daily'
  // is still used by the daily page's prompt banner.
  const [pvtReturn, setPvtReturn] = useState<'monthly' | 'daily'>('monthly')
  // 不調日モードと振り返り (2026-12-29). The 不調日モード screen is for `date`.
  // A review opened from a daily page goes back there (with 「保存しました」),
  // one opened from the list goes back to the list.
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null)
  const [reviewReturn, setReviewReturn] = useState<'daily' | 'reviewList'>('daily')
  const [reviewSavedFlash, setReviewSavedFlash] = useState(false)
  const roughState = useRoughPeriods()
  // While today's page shows the 振り返り card, 「しばらく空きました」 stays
  // hidden: the card already says it (spec 2026-12-29, UI/UX review).
  const reviewCardToday =
    roughState !== undefined && cardChunksFor(roughState.today, roughState.periods, roughState.reviews).length > 0

  useEffect(() => {
    if (!reviewSavedFlash) return
    const t = window.setTimeout(() => setReviewSavedFlash(false), 2000)
    return () => window.clearTimeout(t)
  }, [reviewSavedFlash])

  function openReview(target: ReviewTarget, from: 'daily' | 'reviewList') {
    setReviewTarget(target)
    setReviewReturn(from)
    window.scrollTo(0, 0)
    setView('review')
  }

  function openLogin(mode: 'start' | 'relogin') {
    setLoginMode(mode)
    setLoginResume(null)
    setView('cloudLogin')
  }

  function openSchedule() {
    setScheduleDate(scheduleToday())
    setScheduleViewMin(null)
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
  // The demo shows neither prompt (spec ◎ポートフォリオ用のデモ版).
  const promptedPvtSlot = usePvtPrompt(appSettings, autoCreatePaused)
  const pvtSlot = IS_DEMO ? null : promptedPvtSlot
  const pvtCount = pvtMaxStimuliOf(appSettings?.pvtMaxStimuli)
  const exportPromptOpen =
    !IS_DEMO &&
    view === 'monthly' && appSettings !== undefined && !autoCreatePaused && shouldPromptWeeklyExport(appSettings)

  // First launch only: if today has no highlight yet, open straight into
  // writing it instead of landing on the monthly overview.
  useEffect(() => {
    void getDailyPage(todayStr()).then((existing) => {
      const todayRecorded = (existing?.highlight ?? '').trim() !== ''
      // The demo starts on the filled-in monthly page and leaves today to the visitor.
      if (!todayRecorded && !IS_DEMO) {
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

  const page = (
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
        suppressed={reviewCardToday}
        onOpenDaily={() => {
          setDate(todayStr())
          setView('daily')
        }}
      />

      {view === 'monthly' && (
        <MonthlyPage
          monthId={monthId}
          roughState={roughState}
          onChangeMonth={setMonthId}
          onOpenSettings={() => setView('settings')}
          onOpenAppSettings={() => setView('appSettings')}
          onOpenSchedule={openSchedule}
          onOpenPvt={() => openPvt('monthly')}
          onOpenReviews={() => {
            window.scrollTo(0, 0)
            setView('reviewList')
          }}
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
            // From the marks, the 記録カレンダー and the habit tracker, all
            // low on the page: open the day from its top (2026-12-29).
            window.scrollTo(0, 0)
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
          onOpenRough={() => {
            window.scrollTo(0, 0)
            setView('rough')
          }}
          onOpenReview={(target) => openReview(target, 'daily')}
          reviewSavedFlash={reviewSavedFlash}
        />
      )}

      {view === 'rough' && (
        <RoughDayPage
          key={date}
          date={date}
          onOpenDaily={() => {
            window.scrollTo(0, 0)
            setView('daily')
          }}
          onFinish={() => {
            window.scrollTo(0, 0)
            setView('monthly')
          }}
        />
      )}

      {view === 'review' && reviewTarget && (
        <RecoveryReviewPage
          key={reviewTarget.kind === 'edit' ? reviewTarget.id : `${reviewTarget.chunk.start}:${reviewTarget.chunk.end}`}
          target={reviewTarget}
          onBack={() => setView(reviewReturn)}
          onSaved={() => {
            setReviewSavedFlash(reviewReturn === 'daily')
            window.scrollTo(0, 0)
            setView(reviewReturn)
          }}
        />
      )}

      {view === 'reviewList' && (
        <RecoveryReviewListPage
          onBack={() => setView('monthly')}
          onWrite={(chunk) => openReview({ kind: 'new', chunk }, 'reviewList')}
          onOpen={(id) => openReview({ kind: 'edit', id }, 'reviewList')}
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
          onBack={() => setView('monthly')}
          onOpenPatterns={(viewMin) => {
            setScheduleViewMin(viewMin)
            window.scrollTo(0, 0)
            setView('patternList')
          }}
          restoreViewMin={scheduleViewMin}
        />
      )}

      {view === 'patternList' && (
        <PatternListPage
          onBack={() => setView('schedule')}
          onOpenPattern={(id) => {
            setPatternId(id)
            window.scrollTo(0, 0)
            setView('patternEdit')
          }}
        />
      )}

      {view === 'patternEdit' && patternId && (
        <PatternEditPage
          patternId={patternId}
          onBack={() => {
            window.scrollTo(0, 0)
            setView('patternList')
          }}
        />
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

  if (DemoFrame) {
    return (
      <Suspense fallback={null}>
        <DemoFrame>{page}</DemoFrame>
      </Suspense>
    )
  }
  return page
}

export default App
