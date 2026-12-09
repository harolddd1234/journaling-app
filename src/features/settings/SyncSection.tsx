import { useState } from 'react'
import { formatLastSynced, useCloudStatus } from '@/db/cloudStatus'
import { countPendingChanges, logout } from '@/db/cloudLogin'

interface SyncSectionProps {
  onOpenLogin: (mode: 'start' | 'relogin') => void
}

type LogoutStep =
  | { kind: 'closed' }
  | { kind: 'checking' }
  | { kind: 'pending' }
  | { kind: 'confirm' }
  | { kind: 'running' }
  | { kind: 'error'; message: string }

const PENDING_NOTE = 'まだクラウドへ送れていない変更があります。ネットにつながった状態で少し待ってから、もう一度お試しください'
const PENDING_STOPPED_NOTE = '同期が止まっているため、送れていない変更があります。先に［ログインし直す］で同期を戻してください'

// 「同期（任意）」欄 (クラウド同期 段階④, placed right before データ管理).
// Not rendered at all without a DB URL, so a build without the URL looks
// exactly as before.
export function SyncSection({ onOpenLogin }: SyncSectionProps) {
  const status = useCloudStatus()
  const [step, setStep] = useState<LogoutStep>({ kind: 'closed' })
  const [exportFirst, setExportFirst] = useState(true)
  const [loggedOut, setLoggedOut] = useState(false)

  if (!status.hasUrl) return null

  async function openLogout() {
    setStep({ kind: 'checking' })
    try {
      setStep((await countPendingChanges()) > 0 ? { kind: 'pending' } : { kind: 'confirm' })
    } catch {
      setStep({ kind: 'error', message: '確認できませんでした。もう一度お試しください' })
    }
  }

  async function runLogout() {
    setStep({ kind: 'running' })
    const result = await logout({ exportFirst })
    if (result === 'done') {
      setStep({ kind: 'closed' })
      setLoggedOut(true)
    } else if (result === 'pending') {
      setStep({ kind: 'pending' })
    } else if (result === 'exportFailed') {
      setStep({ kind: 'error', message: 'エクスポートできなかったため、ログアウトを中止しました' })
    } else {
      setStep({ kind: 'error', message: 'ログアウトできませんでした。少し待ってから、もう一度お試しください' })
    }
  }

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">同期（任意）</h2>
      {status.loggedIn ? (
        <div className="space-y-2 text-sm">
          <p className="break-all">ログイン中: {status.email ?? '（メールアドレス不明）'}</p>
          {status.stopped ? (
            <div className="flex items-center justify-between gap-2">
              <p className="text-amber-800 dark:text-amber-200">同期が止まっています</p>
              <button
                type="button"
                onClick={() => onOpenLogin('relogin')}
                className="shrink-0 rounded border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700"
              >
                ログインし直す
              </button>
            </div>
          ) : (
            <p className="text-xs text-neutral-500">
              最終同期: {status.lastSyncedAt ? formatLastSynced(status.lastSyncedAt) : 'まだありません'}
            </p>
          )}

          {step.kind === 'closed' ? (
            <button type="button" onClick={() => void openLogout()} className="text-xs text-neutral-400 underline">
              ログアウト
            </button>
          ) : (
            <div
              role="alertdialog"
              className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950"
            >
              {step.kind === 'checking' && <p>確認しています…</p>}
              {step.kind === 'pending' && <p>{status.stopped ? PENDING_STOPPED_NOTE : PENDING_NOTE}</p>}
              {step.kind === 'error' && <p>{step.message}</p>}
              {(step.kind === 'confirm' || step.kind === 'running') && (
                <>
                  <p>
                    ログアウトすると、この端末の記録は消えます。クラウドと他の端末には残り、もう一度ログインすれば戻ります。
                  </p>
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={exportFirst}
                      onChange={(e) => setExportFirst(e.target.checked)}
                      disabled={step.kind === 'running'}
                      className="mt-1"
                    />
                    <span>先にデータをエクスポートする（おすすめ）</span>
                  </label>
                </>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStep({ kind: 'closed' })}
                  disabled={step.kind === 'running'}
                  className="rounded px-3 py-1.5 text-sm text-neutral-500 disabled:opacity-40"
                >
                  {step.kind === 'confirm' || step.kind === 'running' ? 'やめる' : '閉じる'}
                </button>
                {(step.kind === 'confirm' || step.kind === 'running') && (
                  <button
                    type="button"
                    onClick={() => void runLogout()}
                    disabled={step.kind === 'running'}
                    className="rounded bg-red-600 px-3 py-1.5 text-sm text-white disabled:opacity-40"
                  >
                    {step.kind === 'running' ? 'ログアウトしています…' : 'ログアウトする'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {loggedOut && <p className="text-sm">ログアウトしました。この端末の記録は空になりました</p>}
          <p className="text-xs text-neutral-400">ログインすると、スマホとPCで同じ記録を使えます（任意）</p>
          <button
            type="button"
            onClick={() => onOpenLogin('start')}
            className="rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700"
          >
            ログイン
          </button>
        </div>
      )}
    </section>
  )
}
