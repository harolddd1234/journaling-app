import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent } from 'react'
import { DailyRoughBlock } from '@/features/rough/DailyRoughBlock'
import type { ReviewTarget } from '@/features/rough/RecoveryReviewPage'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/schema'
import { getDailyPage, saveDailyPage } from '@/db/dailyPages'
import { registerSaveBusyCheck } from '@/db/cloudRecovery'
import { getAppSettings } from '@/db/appSettings'
import { getMonthlyPage } from '@/db/monthlyPages'
import { addDays, isJumpableDate, JUMP_DATE_MAX, JUMP_DATE_MIN, toMonthId } from '@/lib/date'
import { normalizeCustomFlagLabels } from '@/lib/customFlags'
import { healthLogSummaryItems, initialHealthLog } from '@/lib/healthLog'
import { habitSummaryItems, progressSummary, storySummary } from '@/lib/sectionSummary'
import {
  decideRemote,
  pendingDiff,
  toDailyContent,
  type DailyContent,
  type DailyContentKey,
} from '@/lib/dailyPageDiff'
import {
  applyDraft,
  draftFromEntry,
  draftLeaveAction,
  draftMatchesEntry,
  isDraftCommittable,
  isDraftEmpty,
  newDraft,
  newStoryId,
  type StoryDraft,
} from '@/lib/storyEntry'
import { clearStoredDraft, loadStoredDraft, saveStoredDraft } from '@/lib/storyDraftStore'
import type { DailyPageRecord, HealthLog, StoryEntry } from '@/db/types'
import { MarqueeText } from '@/components/MarqueeText'
import { CollapsibleSection } from '@/components/Collapsible'
import { revealField } from '@/components/revealField'
import { HighlightInput } from './HighlightInput'
import { StorySection, type StorySwitchTarget } from './StorySection'
import { HealthLogSection } from './HealthLogSection'
import { HabitTrackerSection } from './HabitTrackerSection'
import { useDailyHabits } from './useDailyHabits'

const EMPTY_HEALTH_LOG: HealthLog = initialHealthLog(undefined, undefined)
// 旧600ms。IMEの変換確定への干渉と保存負荷を下げるため延長した。伸ばした
// ぶんの取りこぼしは、下の pagehide / visibilitychange=hidden での flush で補う。
const AUTOSAVE_DELAY_MS = 1500
// 他の端末の変更を受け取ったときの表示 (クラウド同期 段階③, spec 更新履歴
// 2026-12-02「段階③の決定」). The banner only appears once editing has lasted
// this long, so a change landing during a 1.5s autosave wait doesn't flash it.
const REMOTE_BANNER_DELAY_MS = 2000
// Leaving a field re-checks after this delay, so moving from one field to the
// next isn't taken for "editing ended" (and the tapped field isn't replaced).
const FOCUS_SETTLE_MS = 300
const SYNCED_NOTE_MS = 3000
// 「保存しました」 on a card saved by switching forms (spec 2026-12-25).
const SAVED_NOTE_MS = 2000
const STICKY_TOP_DEFAULT = 'env(safe-area-inset-top)'

interface DailyPageProps {
  date: string
  onChangeDate: (date: string) => void
  onOpenMonthly: () => void
  // 不調日モードと振り返り (2026-12-29).
  onOpenRough: () => void
  onOpenReview: (target: ReviewTarget) => void
  reviewSavedFlash: boolean
}

interface PageState {
  date: string
  highlight: string
  storyEntries: StoryEntry[]
  healthLog: HealthLog
}

interface PendingSave extends PageState {
  /** What the page last knew the DB held: only fields differing from it are written. */
  base: DailyContent
  /** Carried-over bed/wake time not touched: written only if the DB has none. */
  prefilled: DailyContentKey[]
}

type SaveStatus = 'idle' | 'pending' | 'saved' | 'synced'

function contentOf(s: Omit<PageState, 'date'>): DailyContent {
  return toDailyContent({ ...s.healthLog, highlight: s.highlight, storyEntries: s.storyEntries })
}

// 'date' is the header's jump-to-date field: picking a date moves to another
// day, so it must not count as "editing" (spec 2026-12-16「日次ページの見直し」).
function isTextField(el: EventTarget | null): boolean {
  if (el instanceof HTMLTextAreaElement) return true
  if (!(el instanceof HTMLInputElement)) return false
  return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'date'].includes(el.type)
}

/**
 * A stored draft worth reopening for this day's entries, or null. An edit
 * draft whose entry is gone or unchanged is dropped; a new draft whose id was
 * already committed (e.g. on hide) reopens as an edit of it.
 */
function restorableDraft(date: string, entries: StoryEntry[]): StoryDraft | null {
  const stored = loadStoredDraft(date)
  if (!stored) return null
  const entry = entries.find((e) => e.id === stored.id)
  if (stored.mode === 'edit' && (!entry || draftMatchesEntry(stored, entry))) {
    clearStoredDraft(date)
    return null
  }
  if (entry && !entry.structured) {
    clearStoredDraft(date)
    return null
  }
  return entry ? { ...stored, mode: 'edit' } : stored
}

export function DailyPage({ date, onChangeDate, onOpenMonthly, onOpenRough, onOpenReview, reviewSavedFlash }: DailyPageProps) {
  const [loaded, setLoaded] = useState(false)
  const [highlight, setHighlight] = useState('')
  const [storyEntries, setStoryEntries] = useState<StoryEntry[]>([])
  // The one open 「出来事を記録」 form. Lives here, not in StorySection, so it
  // survives the section collapsing and is reachable from the leave handlers
  // below. Not part of the autosave: it only reaches storyEntries on commit.
  const [draft, setDraft] = useState<StoryDraft | null>(null)
  const [draftRestored, setDraftRestored] = useState(false)
  const [healthLog, setHealthLog] = useState<HealthLog>(EMPTY_HEALTH_LOG)
  const [prevHealthLog, setPrevHealthLog] = useState<DailyPageRecord | undefined>(undefined)
  const [storyOpen, setStoryOpen] = useState(false)
  const [healthLogOpen, setHealthLogOpen] = useState(false)
  const [habitTrackerOpen, setHabitTrackerOpen] = useState(false)
  // A switch waiting on 「出来事が未入力…」 (the open draft can't be saved).
  const [pendingSwitch, setPendingSwitchState] = useState<StorySwitchTarget | null>(null)
  const pendingSwitchRef = useRef<StorySwitchTarget | null>(null)
  const [savedEntryId, setSavedEntryId] = useState<string | null>(null)
  const savedNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [formScrollKey, setFormScrollKey] = useState(0)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [remoteBanner, setRemoteBanner] = useState(false)
  // The open section's header sticks below the remote banner while it shows.
  const remoteBannerRef = useRef<HTMLDivElement>(null)
  const [remoteBannerHeight, setRemoteBannerHeight] = useState(0)
  const dailyHabits = useDailyHabits(date)
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const monthId = toMonthId(date)
  const monthlyPage = useLiveQuery(() => getMonthlyPage(monthId), [monthId])
  const topGoals = monthlyPage?.goals.filter((g) => monthlyPage.topGoalIds.includes(g.id))
  // Stable reference unless appSettings actually changes, so the memoized
  // HealthLogSection doesn't re-render on every keystroke elsewhere (the
  // `?? normalize(undefined)` fallback would otherwise be a fresh array each render).
  const customFlagLabels = useMemo(
    () => appSettings?.customFlagLabels ?? normalizeCustomFlagLabels(undefined),
    [appSettings],
  )
  // The day's row as the DB holds it now. Changes from another device (or
  // another tab) arrive here; our own saves come back too and are ignored by
  // comparing with baseRef. The date travels with the result: right after a
  // date change the hook still returns the previous date's row for a moment.
  const watched = useLiveQuery(async () => ({ date, row: (await db.dailyPages.get(date)) ?? null }), [date])

  const pendingSaveRef = useRef<PendingSave | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // True between compositionstart and compositionend of any text field in this
  // page (IME conversion in progress). While true we don't arm the autosave
  // timer, so a save + re-render can't land mid-composition and force-commit
  // the candidate on some Android/IME setups.
  const isComposingRef = useRef(false)
  // Synchronous mirrors for the leave handlers, which run from listeners bound
  // on the first render (so they must read refs, never state). committedRef is
  // the latest loaded state of the date in loadedDateRef; it is only written
  // from effects, and only once that date's fetch has landed, so a leave
  // handler can never pair one date with another date's entries.
  const draftRef = useRef<StoryDraft | null>(null)
  const committedRef = useRef<PageState | null>(null)
  const loadedDateRef = useRef<string | null>(null)
  // What this page last knew the DB held for loadedDateRef (storage form):
  // set on (re)load and moved forward when a save is sent. Saves write only
  // the fields differing from it, and a DB row equal to it is our own echo.
  const baseRef = useRef<DailyContent | null>(null)
  // Bed/wake time carried over from the previous day and still untouched
  // (value as prefilled). They don't make the page "unsaved" on their own.
  const prefilledRef = useRef<Map<DailyContentKey, unknown>>(new Map())
  const inFlightRef = useRef(0)
  const focusInFieldRef = useRef(false)
  const remoteChangedRef = useRef(false)
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const syncedNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // While anything here is unsaved, the first-sync recovery must not close
  // and reopen the DB (cloudRecovery.ts, 段階④). Refs only, so register once.
  useEffect(
    () =>
      registerSaveBusyCheck(
        () =>
          pendingSaveRef.current !== null ||
          timerRef.current !== null ||
          inFlightRef.current > 0 ||
          draftRef.current !== null ||
          isComposingRef.current,
      ),
    [],
  )

  const buildPending = useCallback((s: PageState): PendingSave | null => {
    const base = baseRef.current
    if (base === null || loadedDateRef.current !== s.date) return null
    return { ...s, base, prefilled: [...prefilledRef.current.keys()] }
  }, [])

  // useCallback (refs and state setters only): StorySection is memoized to
  // avoid re-rendering its textareas mid IME composition, so the callbacks
  // passed to it must keep their identity.
  const updateDraft = useCallback((next: StoryDraft | null) => {
    draftRef.current = next
    setDraft(next)
    // Backed up on every change (not just on leave): iOS can kill a PWA in
    // the background without firing pagehide.
    if (next !== null) {
      if (isDraftEmpty(next)) clearStoredDraft(next.date)
      else saveStoredDraft(next)
    }
  }, [])

  const closeDraft = useCallback(() => {
    const d = draftRef.current
    if (d) clearStoredDraft(d.date)
    draftRef.current = null
    setDraft(null)
    setDraftRestored(false)
  }, [])

  /**
   * Leave rule for an open form (spec 更新履歴 2026-11-30):
   * - 'stay' (app hidden / pagehide, page may come back): commit if the
   *   required fields are in, keeping the form open as an edit of the entry.
   * - 'close' (story section collapsed): commit and close the form.
   * - 'leave' (date change / unmount): commit; state is about to be dropped.
   * Not committable: the localStorage backup (kept on every change) stays, so
   * the draft reopens next time this day is shown.
   */
  const commitDraftOnLeave = useCallback(
    (kind: 'stay' | 'close' | 'leave') => {
      const d = draftRef.current
      if (d === null) return
      const committed = committedRef.current
      if (!isDraftCommittable(d) || committed === null || committed.date !== d.date) {
        if (kind !== 'stay') {
          draftRef.current = null
          setDraft(null)
          setDraftRestored(false)
        }
        return
      }
      const next = applyDraft(committed.storyEntries, d, new Date())
      if (next !== committed.storyEntries) {
        // Start from the newest pending save of this date if there is one: it
        // is the same state, but keeps an unsaved highlight/health edit intact.
        const pending = pendingSaveRef.current
        const from = pending !== null && pending.date === d.date ? pending : buildPending(committed)
        if (from !== null) pendingSaveRef.current = { ...from, storyEntries: next }
        committedRef.current = { ...committed, storyEntries: next }
      }
      if (kind === 'leave') {
        clearStoredDraft(d.date)
        draftRef.current = null
        return
      }
      setStoryEntries(next)
      if (kind === 'close') {
        closeDraft()
      } else {
        updateDraft({ ...d, mode: 'edit' })
      }
    },
    [buildPending, closeDraft, updateDraft],
  )

  const setPendingSwitch = useCallback((t: StorySwitchTarget | null) => {
    pendingSwitchRef.current = t
    setPendingSwitchState(t)
  }, [])

  const flashSaved = useCallback((id: string) => {
    if (savedNoteTimerRef.current !== null) clearTimeout(savedNoteTimerRef.current)
    setSavedEntryId(id)
    savedNoteTimerRef.current = setTimeout(() => {
      savedNoteTimerRef.current = null
      setSavedEntryId(null)
    }, SAVED_NOTE_MS)
  }, [])

  /**
   * Another card's [編集] / 「＋ 出来事を記録」 / 「＋ 追記」 with a form maybe
   * open (spec 更新履歴 2026-12-25): put the open draft away (discard if
   * untouched, save if it has an event, else ask), then open the target.
   * One function builds the next list once from committedRef: two onChange
   * calls in a row would each start from the same stale list and lose the save.
   * `discard`: the user chose 「入力を消して移る」.
   */
  const switchStoryForm = useCallback(
    (target: StorySwitchTarget, discard = false) => {
      const committed = committedRef.current
      if (committed === null || committed.date !== loadedDateRef.current) return
      let entries = committed.storyEntries
      const d = draftRef.current
      if (d !== null) {
        if (target.kind === 'edit' && target.entryId === d.id) return
        const action = discard ? 'discard' : draftLeaveAction(d, entries)
        // An untouched new form already open: show it rather than make another.
        if (!discard && target.kind === 'new' && action === 'discard' && !entries.some((e) => e.id === d.id)) {
          setPendingSwitch(null)
          setFormScrollKey((k) => k + 1)
          return
        }
        if (action === 'blocked') {
          setPendingSwitch(target)
          setFormScrollKey((k) => k + 1)
          return
        }
        if (action === 'commit') {
          const next = applyDraft(entries, d, new Date())
          if (next !== entries) {
            entries = next
            flashSaved(d.id)
          }
        }
        clearStoredDraft(d.date)
      }
      let nextDraft: StoryDraft | null = null
      if (target.kind === 'new') {
        nextDraft = newDraft(committed.date, new Date())
      } else if (target.kind === 'edit') {
        const entry = entries.find((e) => e.id === target.entryId)
        nextDraft = entry ? draftFromEntry(entry, committed.date) : null
      } else {
        entries = [...entries, { id: newStoryId(), text: '' }]
      }
      if (entries !== committed.storyEntries) {
        committedRef.current = { ...committed, storyEntries: entries }
        setStoryEntries(entries)
      }
      setPendingSwitch(null)
      setDraftRestored(false)
      if (nextDraft !== null) {
        updateDraft(nextDraft)
      } else {
        draftRef.current = null
        setDraft(null)
      }
      setFormScrollKey((k) => k + 1)
    },
    [flashSaved, setPendingSwitch, updateDraft],
  )

  const discardAndSwitch = useCallback(() => {
    const target = pendingSwitchRef.current
    if (target !== null) switchStoryForm(target, true)
  }, [switchStoryForm])

  const keepEditing = useCallback(() => setPendingSwitch(null), [setPendingSwitch])

  // Typing in the form withdraws the question: the answer may have changed
  // (an event typed), so the next tap decides again.
  const editDraft = useCallback(
    (next: StoryDraft) => {
      setPendingSwitch(null)
      updateDraft(next)
    },
    [setPendingSwitch, updateDraft],
  )

  function scheduleSave() {
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(flush, AUTOSAVE_DELAY_MS)
  }

  function flush() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const pending = pendingSaveRef.current
    if (pending === null) return
    pendingSaveRef.current = null
    // Move the base forward before the write lands, so the write's own echo
    // (watched below) reads as "same as base" rather than a remote change.
    if (loadedDateRef.current === pending.date) {
      baseRef.current = contentOf(pending)
      prefilledRef.current = new Map()
    }
    inFlightRef.current++
    void saveDailyPage(
      pending.date,
      { ...pending.healthLog, highlight: pending.highlight, storyEntries: pending.storyEntries },
      { base: pending.base, prefilled: pending.prefilled },
    )
      .then(() => setSaveStatus('saved'))
      .finally(() => {
        inFlightRef.current--
        resolveRemoteIfIdle()
      })
  }

  // --- 他の端末の変更 ---------------------------------------------------------

  /** Editing = anything a reload would disturb. `ignoreFocus` for the app returning to the front. */
  function isEditing(ignoreFocus = false): boolean {
    return (
      pendingSaveRef.current !== null ||
      timerRef.current !== null ||
      inFlightRef.current > 0 ||
      draftRef.current !== null ||
      isComposingRef.current ||
      (!ignoreFocus && focusInFieldRef.current)
    )
  }

  function clearRemoteState() {
    remoteChangedRef.current = false
    if (bannerTimerRef.current !== null) {
      clearTimeout(bannerTimerRef.current)
      bannerTimerRef.current = null
    }
    setRemoteBanner(false)
  }

  /** Sets the page (and its base) from DB rows. Used for the first load and every reload. */
  function applyLoaded(forDate: string, existing: DailyPageRecord | undefined, prev: DailyPageRecord | undefined) {
    const entries = existing?.storyEntries ?? []
    const log = initialHealthLog(existing, prev)
    baseRef.current = toDailyContent(existing)
    const prefilled = new Map<DailyContentKey, unknown>()
    for (const k of ['bedTime', 'wakeTime'] as const) {
      if (existing?.[k] === undefined && log[k] !== undefined) prefilled.set(k, log[k])
    }
    prefilledRef.current = prefilled
    loadedDateRef.current = forDate
    committedRef.current = { date: forDate, highlight: existing?.highlight ?? '', storyEntries: entries, healthLog: log }
    setHighlight(existing?.highlight ?? '')
    setStoryEntries(entries)
    setHealthLog(log)
    setPrevHealthLog(prev)
  }

  function reloadFromDb(ignoreFocus = false) {
    const d = loadedDateRef.current
    if (d === null) return
    void Promise.all([getDailyPage(d), getDailyPage(addDays(d, -1))]).then(([existing, prev]) => {
      if (loadedDateRef.current !== d) return
      // Editing may have started while reading: wait for it to end instead.
      if (isEditing(ignoreFocus)) {
        markRemoteChanged()
        return
      }
      clearRemoteState()
      applyLoaded(d, existing, prev)
      setSaveStatus('synced')
      if (syncedNoteTimerRef.current !== null) clearTimeout(syncedNoteTimerRef.current)
      syncedNoteTimerRef.current = setTimeout(() => {
        syncedNoteTimerRef.current = null
        setSaveStatus((s) => (s === 'synced' ? 'idle' : s))
      }, SYNCED_NOTE_MS)
    })
  }

  function markRemoteChanged() {
    remoteChangedRef.current = true
    if (bannerTimerRef.current !== null) return
    bannerTimerRef.current = setTimeout(() => {
      bannerTimerRef.current = null
      if (remoteChangedRef.current && isEditing()) setRemoteBanner(true)
    }, REMOTE_BANNER_DELAY_MS)
  }

  /**
   * Called whenever some part of "editing" may have ended. With a remote
   * change waiting: once only the autosave wait is left, save right away;
   * once nothing is left, reload.
   */
  function resolveRemoteIfIdle() {
    if (!remoteChangedRef.current) return
    const onlySaveLeft =
      draftRef.current === null && !isComposingRef.current && !focusInFieldRef.current && inFlightRef.current === 0
    if (onlySaveLeft && pendingSaveRef.current !== null) {
      flush()
      return
    }
    if (!isEditing()) reloadFromDb()
  }

  useEffect(() => {
    if (!watched || !loaded || watched.date !== loadedDateRef.current) return
    const base = baseRef.current
    if (base === null) return
    const action = decideRemote(base, toDailyContent(watched.row), isEditing())
    if (action === 'reload') reloadFromDb()
    else if (action === 'defer') markRemoteChanged()
    // Reads refs only; reacting to `watched` is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watched, loaded])

  // The form closing can end "editing", and drops a pending question
  // (closed, cancelled, or the date changed).
  useEffect(() => {
    if (draft === null) {
      setPendingSwitch(null)
      resolveRemoteIfIdle()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  // A one-shot fetch per date; later changes to the row come through
  // `watched` above (another device or tab), not by re-fetching here.
  useEffect(() => {
    let cancelled = false
    setLoaded(false)
    setSaveStatus('idle')
    // A focused field of the previous day is gone without a blur.
    focusInFieldRef.current = false
    loadedDateRef.current = null
    committedRef.current = null
    baseRef.current = null
    prefilledRef.current = new Map()
    draftRef.current = null
    setDraft(null)
    setDraftRestored(false)
    clearRemoteState()
    void Promise.all([getDailyPage(date), getDailyPage(addDays(date, -1))]).then(([existing, prev]) => {
      if (cancelled) return
      applyLoaded(date, existing, prev)
      const restored = restorableDraft(date, existing?.storyEntries ?? [])
      if (restored) {
        draftRef.current = restored
        setDraft(restored)
        setDraftRestored(true)
        setStoryOpen(true)
      }
      setLoaded(true)
    })
    return () => {
      cancelled = true
      // Leaving this date (navigation or unmount): commit an open form, then
      // don't wait out the debounce.
      commitDraftOnLeave('leave')
      flush()
    }
    // commitDraftOnLeave is stable (useCallback over refs/setters only).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, commitDraftOnLeave])

  // Keep committedRef on the current state of the loaded date (see above).
  useEffect(() => {
    if (!loaded || loadedDateRef.current !== date) return
    committedRef.current = { date, highlight, storyEntries, healthLog }
  }, [date, highlight, storyEntries, healthLog, loaded])

  // Autosave: queue a save only when the page differs from what the DB held
  // (the base). Loading or reloading sets state equal to the base, so it
  // never re-saves by itself; carried-over times count once touched.
  useEffect(() => {
    if (!loaded || loadedDateRef.current !== date || baseRef.current === null) return
    for (const [k, v] of prefilledRef.current) {
      if (healthLog[k as keyof HealthLog] !== v) prefilledRef.current.delete(k)
    }
    const state: PageState = { date, highlight, storyEntries, healthLog }
    const diff = pendingDiff(baseRef.current, contentOf(state), new Set(prefilledRef.current.keys()))
    if (Object.keys(diff).length === 0) {
      // Back to what's saved (e.g. typed then deleted): nothing to write.
      pendingSaveRef.current = null
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      setSaveStatus((s) => (s === 'pending' ? 'idle' : s))
      resolveRemoteIfIdle()
      return
    }
    pendingSaveRef.current = buildPending(state)
    // Immediate, regardless of the debounce: the user should see "保存中…" the
    // moment they type. Re-setting the same value is a no-op re-render.
    setSaveStatus('pending')
    // Don't start the timer while an IME composition is active. compositionend
    // is normally followed by a final onChange, which re-runs this effect and
    // arms the timer then; endComposition() below is the fallback if it isn't.
    if (isComposingRef.current) return
    scheduleSave()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, highlight, storyEntries, healthLog, loaded])

  // Debounce delay is long enough that closing the tab, an OS tab discard, or
  // the PWA autoUpdate reload could drop the last edit. flush() on the way out.
  // Coming back to the front reloads a page another device changed meanwhile,
  // even with the cursor still in a field (the hide already saved, so only the
  // cursor would hold it back, and typing on would build on the stale page).
  useEffect(() => {
    // Both count as 'stay': the page can come back (app switch, notification
    // centre, bfcache), so the form stays open as an edit of what was saved.
    function handlePageHide() {
      commitDraftOnLeave('stay')
      flush()
    }
    function handleVisibility() {
      if (document.visibilityState === 'hidden') {
        commitDraftOnLeave('stay')
        flush()
        return
      }
      if (remoteChangedRef.current && !isEditing(true)) reloadFromDb(true)
    }
    window.addEventListener('pagehide', handlePageHide)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commitDraftOnLeave])

  // Timers die with the page.
  useEffect(
    () => () => {
      if (bannerTimerRef.current !== null) clearTimeout(bannerTimerRef.current)
      if (syncedNoteTimerRef.current !== null) clearTimeout(syncedNoteTimerRef.current)
      if (savedNoteTimerRef.current !== null) clearTimeout(savedNoteTimerRef.current)
    },
    [],
  )

  // The banner's height (it may wrap to 2 lines, plus the status bar).
  useLayoutEffect(() => {
    setRemoteBannerHeight(remoteBanner ? (remoteBannerRef.current?.offsetHeight ?? 0) : 0)
  }, [remoteBanner])
  const stickyTop = remoteBannerHeight > 0 ? `${remoteBannerHeight}px` : STICKY_TOP_DEFAULT

  function handleCompositionStart() {
    isComposingRef.current = true
  }

  // Fires on compositionend and on blur (focus moving to another field can
  // swallow compositionend). Clearing the flag on blur too keeps it from
  // sticking true and silently freezing autosave for the rest of the visit.
  function endComposition() {
    if (!isComposingRef.current) return
    isComposingRef.current = false
    if (pendingSaveRef.current !== null) scheduleSave()
  }

  function handleFocus(e: FocusEvent) {
    if (isTextField(e.target)) focusInFieldRef.current = true
  }

  function handleBlur(e: FocusEvent) {
    endComposition()
    // Moving straight into another text field of this page: still editing.
    if (isTextField(e.relatedTarget) && e.currentTarget.contains(e.relatedTarget as Node)) return
    focusInFieldRef.current = false
    setTimeout(() => {
      if (isTextField(document.activeElement)) {
        focusInFieldRef.current = true
        return
      }
      resolveRemoteIfIdle()
    }, FOCUS_SETTLE_MS)
  }

  function toggleStory() {
    if (storyOpen) {
      // Collapsing unmounts the section: apply the leave rule first.
      commitDraftOnLeave('close')
      setStoryOpen(false)
      return
    }
    setStoryOpen(true)
    // A draft backed up when the section was closed earlier on this day.
    if (draftRef.current === null) {
      const restored = restorableDraft(date, storyEntries)
      if (restored) {
        draftRef.current = restored
        setDraft(restored)
        setDraftRestored(true)
      }
    }
  }

  // Closed-header summaries (spec 2026-12-25). Carried-over bed/wake times
  // count as not entered until saved (prefilledRef empties on save, which
  // also re-renders through the save status).
  const healthItems = healthLogSummaryItems(healthLog, customFlagLabels, new Set(prefilledRef.current.keys()))
  const habitItems = dailyHabits ? habitSummaryItems(dailyHabits.habits, dailyHabits.statusByHabitId) : []

  // Opened by a tap: show the first empty row (the content top when all are in).
  function revealFirstEmpty(items: { id: string; entered: boolean }[]) {
    return (content: HTMLElement) => revealField(content, items.find((i) => !i.entered)?.id)
  }

  return (
    <div
      className="space-y-6 p-4"
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={endComposition}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {remoteBanner && (
        // Overlaid, not inserted: pushing the page down would move the field
        // being typed in.
        // Starts below the status bar's area (painted), so it isn't hidden
        // under it in the home-screen app; a stuck section header moves below it.
        <div
          ref={remoteBannerRef}
          className="fixed inset-x-0 top-0 z-40 mx-auto max-w-md bg-amber-50 pt-[env(safe-area-inset-top)] dark:bg-amber-950"
          aria-live="polite"
        >
          <p className="px-4 py-2 text-sm text-amber-900 shadow-sm dark:text-amber-100">
            他の端末で更新がありました。入力欄から離れると最新の内容に切り替わります
          </p>
        </div>
      )}

      {/* The top stays while a day loads, so the date field (and its open
          picker) isn't unmounted on a date change (UI/UX + senior review). */}
      <div className="space-y-3">
        {/* Same look as the monthly page's 「今日を記録する」 (2026-12-16). */}
        <button
          type="button"
          onClick={onOpenMonthly}
          className="w-full rounded bg-neutral-900 py-2 text-white dark:bg-white dark:text-neutral-900"
        >
          月次ページへ
        </button>

        <header className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => onChangeDate(addDays(date, -1))}
            aria-label="前の日"
            className="-mx-3 inline-flex h-11 w-11 items-center justify-center"
          >
            ←
          </button>
          {/* Tap the date to pick a day. A transparent native date field covers
              it: iOS opens its picker only for a real, visible-size field. */}
          <div className="relative rounded focus-within:ring-2 focus-within:ring-neutral-400">
            <h1 className="flex min-h-11 items-center gap-1 px-3 text-lg font-medium">
              <span className="underline decoration-neutral-400 decoration-dotted underline-offset-4">{date}</span>
              <span aria-hidden="true" className="text-xs text-neutral-400">
                ▾
              </span>
            </h1>
            <input
              type="date"
              aria-label="日付を選んで移動"
              value={date}
              min={JUMP_DATE_MIN}
              max={JUMP_DATE_MAX}
              onClick={(e) => {
                // Desktop browsers open the picker only from its (hidden) icon.
                try {
                  e.currentTarget.showPicker?.()
                } catch {
                  // Not allowed here (e.g. already open): the tap still focuses.
                }
              }}
              onChange={(e) => {
                const v = e.target.value
                // Ignore a cleared field and half-typed years (desktop typing).
                if (!isJumpableDate(v) || v === date) return
                e.currentTarget.blur()
                onChangeDate(v)
              }}
              // text-base (16px): iOS zooms into smaller inputs on focus.
              className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 text-base"
            />
          </div>
          <button
            type="button"
            onClick={() => onChangeDate(addDays(date, 1))}
            aria-label="次の日"
            className="-mx-3 inline-flex h-11 w-11 items-center justify-center"
          >
            →
          </button>
        </header>
      </div>

      <DailyRoughBlock
        key={date}
        date={date}
        onOpenRough={onOpenRough}
        onOpenReview={onOpenReview}
        savedFlash={reviewSavedFlash}
      />

      {!loaded ? (
        <p className="text-sm text-neutral-500">読み込み中...</p>
      ) : (
        <>
          {topGoals && topGoals.length > 0 && (
            <MarqueeText
              text={`今月の目標: ${topGoals.map((g) => g.text).join('　/　')}`}
              className="text-xs text-neutral-400"
            />
          )}

          <HighlightInput value={highlight} onChange={setHighlight} />

          {/* 任意の記録欄: 体調ログ → ストーリー日記 → 習慣トラッカー, one
              shared fold (spec 更新履歴 2026-12-25). */}
          <div className="space-y-3">
            <CollapsibleSection
              title="体調ログ"
              note="（任意）"
              summary={progressSummary(healthItems)}
              open={healthLogOpen}
              onToggle={() => setHealthLogOpen((open) => !open)}
              stickyTop={stickyTop}
              onUserOpen={revealFirstEmpty(healthItems)}
            >
              <HealthLogSection
                key={date}
                value={healthLog}
                prevValue={prevHealthLog}
                onChange={setHealthLog}
                customFlagLabels={customFlagLabels}
              />
            </CollapsibleSection>

            {/* Every way of closing goes through toggleStory (the leave rule). */}
            <CollapsibleSection
              title="ストーリー日記"
              note="（任意）"
              summary={storySummary(storyEntries)}
              open={storyOpen}
              onToggle={toggleStory}
              stickyTop={stickyTop}
            >
              <StorySection
                value={storyEntries}
                onChange={setStoryEntries}
                draft={draft}
                onDraftChange={editDraft}
                onDraftClose={closeDraft}
                onSwitch={switchStoryForm}
                switchBlocked={pendingSwitch !== null}
                onDiscardAndSwitch={discardAndSwitch}
                onKeepEditing={keepEditing}
                scrollKey={formScrollKey}
                savedEntryId={savedEntryId}
                restored={draftRestored}
              />
            </CollapsibleSection>

            <CollapsibleSection
              title="習慣トラッカー"
              note="（任意）"
              summary={progressSummary(habitItems)}
              open={habitTrackerOpen}
              onToggle={() => setHabitTrackerOpen((open) => !open)}
              stickyTop={stickyTop}
              onUserOpen={revealFirstEmpty(habitItems)}
            >
              <HabitTrackerSection date={date} data={dailyHabits} />
            </CollapsibleSection>
          </div>

          <p aria-live="polite" className="text-center text-xs text-neutral-400">
            {saveStatus === 'pending'
              ? '保存中…'
              : saveStatus === 'saved'
                ? '保存済み'
                : saveStatus === 'synced'
                  ? '他の端末の更新を反映しました'
                  : ' '}
          </p>
        </>
      )}
    </div>
  )
}
