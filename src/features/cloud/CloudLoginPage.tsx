import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { useObservable } from 'dexie-react-hooks'
import { db } from '@/db/schema'
import { saveBackup } from '@/db/export'
import { summarizeLocalRecords, type LocalRecordsSummary } from '@/db/localRecords'
import { useAutoCreatePaused, useJoining } from '@/db/syncGate'
import {
  clearFlow,
  LoginSession,
  rememberedEmail,
  rememberEmail,
  saveFlow,
  type PendingFlow,
} from '@/db/cloudLogin'

// ログイン画面 (クラウド同期 段階④b, spec 更新履歴「段階④の決定」).
// One screen: 三択 (only when this device has records) → email → code → done.

interface CloudLoginPageProps {
  mode: 'start' | 'relogin'
  /** A flow remembered across a reload (iPhone PWA while the mail app was open). */
  resume: PendingFlow | null
  onClose: () => void
  onDone: () => void
}

interface Choice {
  join: boolean
  silent: boolean
  backupSaved: boolean
}

const BTN_PRIMARY =
  'w-full rounded bg-neutral-900 py-2.5 text-sm text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900'
const BTN_CHOICE =
  'w-full rounded border border-neutral-400 px-3 py-3 text-left text-sm disabled:opacity-40 dark:border-neutral-600'
const INPUT =
  'w-full rounded border border-neutral-300 px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900'

function monthDay(date: string): string {
  const [, m, d] = date.split('-').map(Number)
  return `${m}月${d}日`
}

export function CloudLoginPage({ mode, resume, onClose, onDone }: CloudLoginPageProps) {
  const user = useObservable(db.cloud.currentUser)
  const [stage, setStage] = useState<'checking' | 'choose' | 'login'>(
    mode === 'relogin' || resume !== null ? 'login' : 'checking',
  )
  const [summary, setSummary] = useState<LocalRecordsSummary | null>(null)
  const [choice, setChoice] = useState<Choice | null>(
    resume ? { join: resume.join, silent: resume.silentJoin, backupSaved: resume.backupSaved } : null,
  )
  const [backupOn, setBackupOn] = useState(true)
  const [busy, setBusy] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)

  // Look at this device's records once (and again after a silent join found new ones).
  useEffect(() => {
    if (stage !== 'checking') return
    let alive = true
    void summarizeLocalRecords().then(
      (s) => {
        if (!alive) return
        if (s.hasRecords) {
          setSummary(s)
          setStage('choose')
        } else {
          // No records: join silently (an empty device would otherwise upload
          // its empty habit slots and default settings).
          const c = { join: true, silent: true, backupSaved: false }
          saveFlow({ mode: 'start', join: true, silentJoin: true, backupSaved: false })
          setChoice(c)
          setStage('login')
        }
      },
      () => alive && setPageError('この端末の記録を確かめられませんでした'),
    )
    return () => {
      alive = false
    }
  }, [stage])

  async function choose(join: boolean) {
    setBusy(true)
    setPageError(null)
    try {
      if (backupOn) await saveBackup({ download: true })
    } catch {
      setPageError('バックアップを保存できなかったため、中止しました。記録はそのまま残っています')
      setBusy(false)
      return
    }
    saveFlow({ mode: 'start', join, silentJoin: false, backupSaved: backupOn })
    setChoice({ join, silent: false, backupSaved: backupOn })
    setStage('login')
    setBusy(false)
  }

  function close() {
    clearFlow()
    onClose()
  }

  // Logged in already when the page opened (e.g. the login finished just
  // before a reload): nothing to do for 'start'.
  const [loggedInAtOpen, setLoggedInAtOpen] = useState<boolean | null>(null)
  useEffect(() => {
    if (loggedInAtOpen === null && user !== undefined && !user.isLoading) setLoggedInAtOpen(user.isLoggedIn === true)
  }, [user, loggedInAtOpen])
  useEffect(() => {
    if (mode === 'start' && loggedInAtOpen) clearFlow()
  }, [mode, loggedInAtOpen])

  if (mode === 'start' && loggedInAtOpen) {
    return (
      <Shell onBack={onClose}>
        <p className="text-sm">すでにログインしています。</p>
        <button type="button" onClick={onDone} className={BTN_PRIMARY}>
          月のページへ
        </button>
      </Shell>
    )
  }

  return (
    <Shell onBack={close}>
      {pageError && <ErrorBox>{pageError}</ErrorBox>}

      {stage === 'checking' && !pageError && <p className="text-sm text-neutral-500">確認しています…</p>}

      {stage === 'choose' && summary && (
        <div className="space-y-4">
          <h2 className="text-base font-medium">ほかの端末で、もうログインしましたか？</h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            この端末の記録:{' '}
            {summary.dailyCount > 0
              ? `日次 ${summary.dailyCount}日分（最新 ${summary.latestDate ? monthDay(summary.latestDate) : '—'}）`
              : '月の目標・スケジュールなどの記録があります'}
          </p>
          <div className="space-y-3">
            {/* 「捨てて合わせる」が上（段階⑤の決定）: 2台目以降のほうが多く、上を押しても安全な側にする */}
            <div className="space-y-1">
              <button type="button" disabled={busy} onClick={() => void choose(true)} className={BTN_CHOICE}>
                この端末のデータを捨ててクラウドに合わせる
              </button>
              <p className="text-xs text-neutral-500">スマホなどで同期済みならこちら</p>
            </div>
            <div className="space-y-1">
              <button type="button" disabled={busy} onClick={() => void choose(false)} className={BTN_CHOICE}>
                この端末が最初（クラウドへ上げる）
              </button>
              <p className="text-xs text-neutral-500">まだ1台もログインしていないときだけ</p>
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={backupOn} onChange={(e) => setBackupOn(e.target.checked)} className="mt-1" />
            <span>
              選ぶ前にバックアップを保存する（おすすめ）
              <span className="block text-xs text-neutral-500">
                今の記録のJSONがダウンロードされます。選び間違えたときに、インポートで戻せます。
              </span>
            </span>
          </label>
          {busy && <p className="text-xs text-neutral-500">バックアップを保存しています…</p>}
          <button type="button" onClick={close} className="text-sm text-neutral-500 underline">
            やめる
          </button>
        </div>
      )}

      {stage === 'login' && (choice || mode === 'relogin') && (
        <LoginSteps
          mode={mode}
          choice={choice ?? { join: false, silent: false, backupSaved: false }}
          resumed={resume !== null}
          fixedEmail={mode === 'relogin' ? (user?.email ?? undefined) : undefined}
          onRecordsAppeared={() => setStage('checking')}
          onDone={() => {
            clearFlow()
            onDone()
          }}
          onClose={close}
        />
      )}
    </Shell>
  )
}

function Shell({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <div className="space-y-6 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">同期のログイン</h1>
        <button type="button" onClick={onBack} className="underline">
          戻る
        </button>
      </header>
      {children}
    </div>
  )
}

function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">{children}</p>
  )
}

interface LoginStepsProps {
  mode: 'start' | 'relogin'
  choice: Choice
  resumed: boolean
  fixedEmail: string | undefined
  onRecordsAppeared: () => void
  onDone: () => void
  onClose: () => void
}

function LoginSteps({ mode, choice, resumed, fixedEmail, onRecordsAppeared, onDone, onClose }: LoginStepsProps) {
  // A fresh session per attempt: after a failed join the tables must be wiped
  // again (auto-creation resumed in between).
  const [attempt, setAttempt] = useState(0)
  const [session, setSession] = useState(() => newSession())
  function newSession(): LoginSession {
    return new LoginSession(db.cloud, { join: choice.join, silentJoin: choice.silent, fixedEmail })
  }
  const state = useSyncExternalStore(session.subscribe, session.getState)
  const joining = useJoining()
  // Not joining: paused ⇔ logged in but this user's first sync isn't done yet.
  const uploading = useAutoCreatePaused()
  const [email, setEmail] = useState(() => rememberedEmail())
  const [code, setCode] = useState('')
  const started = useRef(-1)

  useEffect(() => {
    session.attach()
    return () => session.detach()
  }, [session])

  // ログインし直す starts right away (the tokens may still be good).
  useEffect(() => {
    if (mode !== 'relogin' || started.current === attempt) return
    started.current = attempt
    session.start()
  }, [mode, session, attempt])

  useEffect(() => {
    if (state.phase === 'recordsAppeared') onRecordsAppeared()
    if (state.phase === 'done' || state.phase === 'failed') clearFlow()
  }, [state.phase, onRecordsAppeared])

  function retry() {
    setCode('')
    setSession(newSession())
    setAttempt((a) => a + 1)
  }

  function sendCode(e: FormEvent) {
    e.preventDefault()
    if (!email.trim()) return
    rememberEmail(email)
    setCode('')
    session.start(email)
  }

  function submitCode(e: FormEvent) {
    e.preventDefault()
    if (!code.trim()) return
    void session.submitCode(code)
  }

  function submitAddonEmail(e: FormEvent) {
    e.preventDefault()
    if (!email.trim()) return
    rememberEmail(email)
    session.submitEmail(email)
  }

  const { phase, message } = state

  if (phase === 'done') {
    return (
      <div className="space-y-4">
        <p className="text-sm">
          {state.resynced ? '同期をやり直しました。' : 'ログインしました。'}
        </p>
        {state.cleared &&
          (joining ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              クラウドの記録を受け取っています…（このまま他の画面へ移っても大丈夫です）
            </p>
          ) : (
            <p className="text-sm text-neutral-600 dark:text-neutral-300">クラウドの記録を受け取りました。</p>
          ))}
        {/* この端末が最初・ログインし直す: そのユーザーでの最初の同期が終わる
            (persistedSyncState.realms に入る) までは送信中とみなす（段階⑤の決定） */}
        {!state.cleared &&
          (uploading ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              クラウドへ送っています…（このままアプリを開いておいてください）
            </p>
          ) : (
            <p className="text-sm text-neutral-600 dark:text-neutral-300">クラウドへ送りました。</p>
          ))}
        <button type="button" onClick={onDone} className={BTN_PRIMARY}>
          月のページへ
        </button>
      </div>
    )
  }

  if (phase === 'failed') {
    return (
      <div className="space-y-4">
        <p className="text-sm">
          この端末は、選んだとおり空になっています。もう一度ログインすると、クラウドの記録を受け取れます。
        </p>
        {choice.backupSaved && (
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            手元の記録が必要になったら、保存したバックアップからインポートで戻せます。
          </p>
        )}
        <button type="button" onClick={retry} className={BTN_PRIMARY}>
          もう一度ログインする
        </button>
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="space-y-4">
        <ErrorBox>{message}</ErrorBox>
        <button type="button" onClick={retry} className={BTN_PRIMARY}>
          やり直す
        </button>
        <button type="button" onClick={onClose} className="text-sm text-neutral-500 underline">
          やめる
        </button>
      </div>
    )
  }

  if (phase === 'alert') {
    return (
      <div className="space-y-4">
        <ErrorBox>{message}</ErrorBox>
        <button type="button" onClick={() => session.acknowledgeAlert()} className={BTN_PRIMARY}>
          OK
        </button>
      </div>
    )
  }

  if (phase === 'code' || phase === 'verifying') {
    const verifying = phase === 'verifying'
    return (
      <form onSubmit={submitCode} className="space-y-4">
        <p className="text-sm">
          <span className="break-all font-medium">{state.email}</span> にコードを送りました。メールに書かれたコードを入れてください。
        </p>
        {message && <ErrorBox>{message}</ErrorBox>}
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label="コード"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={verifying}
          className={INPUT}
        />
        <p className="text-xs text-neutral-500">
          届かないときは迷惑メールフォルダもご確認ください。iPhoneでは、キーボードの上にメールのコードが候補として出ることがあります。
        </p>
        <button type="submit" disabled={verifying || !code.trim()} className={BTN_PRIMARY}>
          {verifying ? '確認しています…' : 'ログイン'}
        </button>
        <div className="flex justify-between text-sm">
          <button type="button" disabled={verifying} onClick={() => session.resend()} className="underline disabled:opacity-40">
            コードを送り直す
          </button>
          {fixedEmail === undefined && (
            <button type="button" disabled={verifying} onClick={() => session.cancel()} className="underline disabled:opacity-40">
              メールアドレスを変える
            </button>
          )}
        </div>
      </form>
    )
  }

  if (mode === 'relogin') {
    // sending / email (the addon's email question is answered automatically).
    return (
      <div className="space-y-2">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          確認しています…{fixedEmail ? `（${fixedEmail}）` : ''}
        </p>
        {message && <ErrorBox>{message}</ErrorBox>}
      </div>
    )
  }

  // idle (our own email form), sending, or the addon asking for the email again.
  const sending = phase === 'sending'
  const addonAsks = phase === 'email'
  return (
    <form onSubmit={addonAsks ? submitAddonEmail : sendCode} className="space-y-4">
      {resumed && phase === 'idle' && (
        <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          メールを確認している間に画面が読み込み直されました。お手数ですが、もう一度コードを送ってください（届いた新しいメールのコードを使います）。
        </p>
      )}
      {choice.join && !choice.silent && phase === 'idle' && (
        <p className="text-xs text-neutral-500">
          この端末の記録は、コードを入れて［ログイン］を押したときに消え、クラウドの記録に置き換わります。
        </p>
      )}
      {message && <ErrorBox>{message}</ErrorBox>}
      <label className="block space-y-1">
        <span className="text-sm text-neutral-600 dark:text-neutral-300">メールアドレス</span>
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={sending}
          className={INPUT}
        />
      </label>
      <button type="submit" disabled={sending || !email.trim()} className={BTN_PRIMARY}>
        {sending ? '送信中…' : 'コードを送る'}
      </button>
    </form>
  )
}
