import { useEffect, useRef, useState, type Ref } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ScoreInput } from '@/components/ScoreInput'
import { getAppSettings } from '@/db/appSettings'
import { addPvtSession, clearPvtDraft, writePvtDraft, type NewPvtSession } from '@/db/pvtSessions'
import { registerSaveBusyCheck } from '@/db/cloudRecovery'
import type { PvtInputType, PvtSessionRecord } from '@/db/types'
import { toDateStr, toLocalIso } from '@/lib/date'
import { newId } from '@/lib/id'
import {
  canPause,
  dominantInput,
  engineFrame,
  enginePause,
  enginePress,
  engineResume,
  pvtMaxStimuliOf,
  pvtProtocolFor,
  pvtSlotOf,
  pvtTimeSlotOf,
  startEngine,
  stimuliCount,
  summarizeTrials,
  type PvtEngine,
} from '@/lib/pvt'
import { STORY_RATING_FIELDS } from '@/lib/storyEntry'
import { APP_VERSION, createCue, isCoarsePointer, platformName, playCue, pointerInput, requestWakeLock } from './pvtDevice'
import { PvtResultView } from './PvtResultView'

interface PvtPageProps {
  onBack: () => void
  onOpenList: () => void
}

type Stage = 'start' | 'countdown' | 'running' | 'aborted' | 'result'

const SLEEPINESS = STORY_RATING_FIELDS.find((f) => f.key === 'sleepiness')!

// 反応時間テスト PVT-B (2026-12-16, spec ◎反応時間テスト). The running test
// bypasses React: the stimulus is written to the DOM inside the rAF callback
// whose timestamp becomes the stimulus time, and presses come from native
// pointerdown/keydown listeners (event.timeStamp). React only switches stages.
export function PvtPage({ onBack, onOpenList }: PvtPageProps) {
  const [stage, setStage] = useState<Stage>('start')
  const [countdown, setCountdown] = useState(3)
  const [sleepiness, setSleepiness] = useState<number | undefined>(undefined)
  const [saved, setSaved] = useState<PvtSessionRecord | null>(null)
  const coarse = isCoarsePointer()
  // The count is fixed when 開始 is pressed; 開始 waits for the settings.
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const count = appSettings === undefined ? null : pvtMaxStimuliOf(appSettings.pvtMaxStimuli)
  const countRef = useRef(10)

  // Set when 開始 is pressed; read by the running test.
  const startInputRef = useRef<PvtInputType>('touch')
  const cueRef = useRef<AudioContext | null>(null)
  const stageRef = useRef<Stage>('start')
  stageRef.current = stage

  // No cloud-sync DB reopen while the test runs (it would jank the timing).
  useEffect(() => registerSaveBusyCheck(() => stageRef.current === 'countdown' || stageRef.current === 'running'), [])

  useEffect(() => () => void cueRef.current?.close().catch(() => {}), [])

  // 3, 2, 1. Leaving the app, 中断 or Esc now saves nothing and goes back to the start.
  useEffect(() => {
    if (stage !== 'countdown') return
    if (countdown === 0) {
      setStage('running')
      return
    }
    const t = window.setTimeout(() => setCountdown((c) => c - 1), 1000)
    const onHide = () => {
      if (document.visibilityState === 'hidden') setStage('start')
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStage('start')
      else if (e.code === 'Space' || e.key === ' ') e.preventDefault()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [stage, countdown])

  function begin(input: PvtInputType) {
    if (count === null) return
    countRef.current = count
    startInputRef.current = input
    cueRef.current ??= createCue()
    setCountdown(3)
    setStage('countdown')
  }

  if (stage === 'countdown' || stage === 'running') {
    return (
      <div
        className="fixed inset-0 z-50 flex select-none items-center justify-center bg-black text-neutral-300"
        style={{ touchAction: 'none', overscrollBehavior: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
      >
        {stage === 'countdown' ? (
          <>
            <span className="text-6xl tabular-nums">{countdown}</span>
            <AbortButton onPress={() => setStage('start')} />
          </>
        ) : (
          <RunningTest
            maxStimuli={countRef.current}
            startInput={startInputRef.current}
            preSleepiness={sleepiness ?? null}
            cue={cueRef.current}
            onFinished={(row, status) => {
              setSaved(row)
              setStage(status === 'completed' ? 'result' : 'aborted')
            }}
          />
        )}
      </div>
    )
  }

  if (stage === 'result' && saved) {
    return <PvtResultView session={saved} onClose={onBack} onOpenList={onOpenList} />
  }

  return (
    <div className="space-y-6 p-4">
      <header className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="-m-2 p-2 text-sm underline">
          戻る
        </button>
        <h1 className="text-base font-medium">反応テスト</h1>
        <button type="button" onClick={onOpenList} className="-m-2 p-2 text-sm underline">
          記録一覧
        </button>
      </header>

      {stage === 'aborted' && (
        <p className="rounded bg-neutral-100 px-3 py-2 text-sm text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">
          中断しました（記録は「中断」として残し、比較には使いません）
        </p>
      )}

      {!coarse && (
        <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          スマホで受けてください。この端末の結果はスマホとは別に扱います
        </p>
      )}

      <div className="space-y-2">
        <p className="text-base">数字が出たらすぐタップ。{count === null ? '' : `${count}回。`}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-500">
          <li>通知をオフに</li>
          <li>いつもと同じ姿勢・同じ手で</li>
          <li>画面の真ん中あたりをタップ</li>
          <li>やめたいときは右上の［中断］</li>
        </ul>
      </div>

      <ScoreInput
        label="今の眠気（任意）"
        value={sleepiness}
        valueLabel={sleepiness === undefined ? undefined : SLEEPINESS.labels[sleepiness as 1 | 2 | 3 | 4 | 5]}
        hint="1なし〜5耐えられない"
        onChange={setSleepiness}
      />

      <button
        type="button"
        onPointerDown={(e) => {
          startInputRef.current = pointerInput(e.pointerType)
        }}
        onClick={(e) => begin(e.detail === 0 ? 'keyboard' : startInputRef.current)}
        disabled={count === null}
        className="w-full rounded bg-neutral-900 py-4 text-base font-medium text-white disabled:opacity-50 dark:bg-white dark:text-neutral-900"
      >
        開始
      </button>
    </div>
  )
}

/**
 * 中断 at the top right, outside the response area (a sibling, not a child:
 * the area's native pointerdown would count it as a press). It never keeps
 * the focus, so a later Space can't press it.
 */
function AbortButton({ onPress, ref }: { onPress: () => void; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPress}
      className="absolute right-3 z-10 flex min-h-11 min-w-11 items-center justify-center px-3 text-xs text-neutral-500"
      style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
    >
      中断
    </button>
  )
}

// Taps that carry on from the test must not pick 中断する at once.
const PAUSE_ARM_DELAY_MS = 1000

function PauseDialog({
  done,
  total,
  onResume,
  onAbort,
}: {
  done: number
  total: number
  onResume: () => void
  onAbort: () => void
}) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setArmed(true), PAUSE_ARM_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [])
  const noFocus = (e: { preventDefault: () => void }) => e.preventDefault()
  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black px-6 text-neutral-300">
      <p className="text-base">一時停止中</p>
      <p className="mt-1 text-sm text-neutral-500">今の数字は記録しません</p>
      <p className="mt-3 text-sm tabular-nums text-neutral-400">
        {done} / {total}回
      </p>
      <button
        type="button"
        tabIndex={-1}
        disabled={!armed}
        onMouseDown={noFocus}
        onClick={onResume}
        className="mt-6 w-56 rounded-lg bg-neutral-200 py-4 text-base font-medium text-neutral-900 disabled:opacity-40"
      >
        続ける
      </button>
      <button
        type="button"
        tabIndex={-1}
        disabled={!armed}
        onMouseDown={noFocus}
        onClick={onAbort}
        className="mt-24 rounded border border-neutral-700 px-5 py-2 text-sm text-neutral-400 disabled:opacity-40"
      >
        中断する
      </button>
      <p className="mt-2 text-xs text-neutral-600">中断した回は比較に使いません</p>
    </div>
  )
}

interface RunningTestProps {
  maxStimuli: number
  startInput: PvtInputType
  preSleepiness: number | null
  cue: AudioContext | null
  onFinished: (row: PvtSessionRecord, status: 'completed' | 'aborted') => void
}

function pad4(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(4, '0')
}

interface TestControls {
  pause: () => void
  resume: () => void
  abort: () => void
}

function RunningTest({ maxStimuli, startInput, preSleepiness, cue, onFinished }: RunningTestProps) {
  const areaRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  const flashRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<HTMLButtonElement>(null)
  const controlsRef = useRef<TestControls | null>(null)
  // Stimuli shown when paused; null = running.
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  // Latest props for the effect below, which runs once.
  const finishedRef = useRef(onFinished)
  finishedRef.current = onFinished

  useEffect(() => {
    const area = areaRef.current
    const text = textRef.current
    if (!area || !text) return

    const startWall = new Date()
    const id = newId('pvt')
    let engine: PvtEngine = startEngine(performance.now(), Math.random, pvtProtocolFor(maxStimuli))
    let timingSource: 'event' | 'now' = 'event'
    let raf = 0
    let over = false
    let shown = ''
    let barCount = -1
    let abortShown = true
    let wakeLock: { release: () => Promise<void> } | null = null
    void requestWakeLock().then((wl) => {
      if (over) void wl?.release()
      else wakeLock = wl
    })

    const build = (status: 'completed' | 'aborted', abortReason: NewPvtSession['abortReason']): NewPvtSession => {
      const now = new Date()
      return {
        id,
        date: toDateStr(startWall),
        startedAt: toLocalIso(startWall),
        endedAt: toLocalIso(now),
        slot: pvtSlotOf(startWall),
        timeSlot: pvtTimeSlotOf(startWall),
        status,
        abortReason,
        excluded: false,
        protocol: engine.protocol,
        device: {
          inputType: dominantInput(engine.trials, startInput),
          coarsePointer: isCoarsePointer(),
          platform: platformName(),
          userAgent: navigator.userAgent,
          appVersion: APP_VERSION,
          timingSource,
        },
        preSleepiness,
        trials: engine.trials,
        summary: summarizeTrials(engine.trials, engine.protocol),
        updatedAt: now.toISOString(),
      }
    }

    let savedTrials = 0
    const saveDraft = () => {
      if (engine.trials.length === savedTrials) return
      savedTrials = engine.trials.length
      writePvtDraft(build('aborted', 'unknown'))
    }

    // Numbers large; 「早すぎ」「反応なし」 small and quiet.
    const show = (s: string) => {
      if (s === shown) return
      text.textContent = s
      text.style.fontSize = /^\d+$/.test(s) ? '3rem' : '1rem'
      shown = s
    }

    // The bar grows when a result appears (not when a number starts), in
    // steps; 中断 hides on the last result.
    const renderChrome = () => {
      const n = stimuliCount(engine)
      if (n !== barCount && barRef.current) {
        barCount = n
        barRef.current.style.width = `${Math.min(100, (n / engine.protocol.maxStimuli) * 100)}%`
      }
      const canAbort = canPause(engine)
      if (canAbort !== abortShown && abortRef.current) {
        abortShown = canAbort
        abortRef.current.style.visibility = canAbort ? 'visible' : 'hidden'
      }
    }

    const render = (ts: number) => {
      const ph = engine.phase
      if (ph.kind === 'stimulus') show(pad4(ts - ph.shownAt))
      else if (ph.kind === 'feedback') show(ph.rtMs === null ? '反応なし' : pad4(ph.rtMs))
      else if (ph.kind === 'wait') show(ts < engine.falseStartUntil ? '早すぎ' : '')
      else show('')
      renderChrome()
    }

    const finish = (status: 'completed' | 'aborted', reason: NewPvtSession['abortReason']) => {
      if (over) return
      over = true
      cancelAnimationFrame(raf)
      void wakeLock?.release().catch(() => {})
      const session = build(status, reason)
      // Synchronous first: iOS may freeze the page before IndexedDB finishes.
      writePvtDraft(session)
      void addPvtSession(session).then(
        (row) => {
          clearPvtDraft()
          finishedRef.current(row, status)
        },
        () => {
          // Left as a draft; the next launch saves it (abortReason kept).
          finishedRef.current({ ...session, isPractice: false }, status)
        },
      )
    }

    const frame = (ts: number) => {
      if (over) return
      const r = engineFrame(engine, ts, Math.random)
      engine = r.engine
      if (r.event === 'timeout') {
        playCue(cue)
        const f = flashRef.current
        if (f) {
          f.style.opacity = '1'
          window.setTimeout(() => {
            f.style.opacity = '0'
          }, 150)
        }
      }
      if (r.event === 'done') {
        finish('completed', null)
        return
      }
      render(ts)
      saveDraft()
      raf = requestAnimationFrame(frame)
    }

    const pressAt = (eventTs: number): number => {
      const now = performance.now()
      if (timingSource === 'event' && Math.abs(eventTs - now) > 1000) timingSource = 'now'
      return timingSource === 'event' ? eventTs : now
    }

    const press = (t: number, input: PvtInputType) => {
      if (over) return
      const r = enginePress(engine, t, input, Math.random)
      engine = r.engine
      if (r.event) {
        render(t)
        saveDraft()
      }
    }

    // 中断 / 続ける / 中断する. The rAF loop keeps running; a paused engine ignores frames and presses.
    const pause = () => {
      if (over || !canPause(engine)) return
      engine = enginePause(engine, performance.now())
      render(performance.now()) // the number goes at once, not on the next frame
      setPausedAt(stimuliCount(engine))
    }
    controlsRef.current = {
      pause,
      resume: () => {
        if (over) return
        engine = engineResume(engine, performance.now(), Math.random)
        setPausedAt(null)
      },
      abort: () => finish('aborted', 'user'),
    }

    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault()
      if (!e.isPrimary) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      press(pressAt(e.timeStamp), pointerInput(e.pointerType))
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pause()
        return
      }
      if (e.code !== 'Space' && e.key !== ' ') return
      e.preventDefault()
      if (e.repeat) return
      press(pressAt(e.timeStamp), 'keyboard')
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') finish('aborted', 'background')
    }
    const onPageHide = () => finish('aborted', 'background')
    const block = (e: Event) => e.preventDefault()

    area.addEventListener('pointerdown', onPointerDown, { passive: false })
    area.addEventListener('touchstart', block, { passive: false })
    area.addEventListener('contextmenu', block)
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    raf = requestAnimationFrame(frame)

    return () => {
      over = true
      controlsRef.current = null
      cancelAnimationFrame(raf)
      void wakeLock?.release().catch(() => {})
      area.removeEventListener('pointerdown', onPointerDown)
      area.removeEventListener('touchstart', block)
      area.removeEventListener('contextmenu', block)
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
    }
    // Runs once per test: props are read at start (maxStimuli, startInput, preSleepiness, cue).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <div ref={areaRef} className="absolute inset-0 flex items-center justify-center">
        <div className="flex h-28 w-56 items-center justify-center rounded-lg border-2 border-neutral-700">
          <span ref={textRef} className="tabular-nums text-amber-300" />
        </div>
        <div
          ref={flashRef}
          className="pointer-events-none absolute inset-0 bg-white transition-opacity duration-150"
          style={{ opacity: 0 }}
        />
      </div>
      <div
        className="pointer-events-none absolute inset-x-0 h-0.5"
        style={{ bottom: 'env(safe-area-inset-bottom)' }}
      >
        <div ref={barRef} className="h-full bg-neutral-700" style={{ width: '0%' }} />
      </div>
      <AbortButton ref={abortRef} onPress={() => controlsRef.current?.pause()} />
      {pausedAt !== null && (
        <PauseDialog
          done={pausedAt}
          total={maxStimuli}
          onResume={() => controlsRef.current?.resume()}
          onAbort={() => controlsRef.current?.abort()}
        />
      )}
    </>
  )
}
