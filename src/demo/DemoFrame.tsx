// ポートフォリオ用のデモ版 (2026-12-20): the banner on top of every screen and,
// on a wide screen, the app shown as a card with 「このアプリについて」 beside
// it. Loaded lazily by App.tsx only in the demo build.
import { useState, type ReactNode } from 'react'
import { db } from '@/db/schema'
import { todayStr } from '@/lib/date'
import { isDemoDataStale } from '@/lib/demo'
import { readSeededOn, resetDemo } from './install'

const REPO_URL = 'https://github.com/harolddd1234/journaling-app'
const PORTFOLIO_URL = 'https://harolddd1234.github.io/'

function formatMonthDay(date: string): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
}

function DemoBanner() {
  const [busy, setBusy] = useState(false)
  const seededOn = readSeededOn()
  const stale = isDemoDataStale(seededOn, todayStr())

  async function handleReset() {
    if (!window.confirm('入力した内容を消して、架空データを入れ直します。よろしいですか？')) return
    setBusy(true)
    try {
      await resetDemo(db)
    } catch (err) {
      console.error('[demo] reset failed', err)
      setBusy(false)
    }
  }

  return (
    <div
      role="note"
      className="flex items-center justify-between gap-2 border-b md:rounded-t-xl border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      <p className="min-w-0">
        <strong>デモ版</strong>・架空のデータです（入力はこの端末だけに保存）
        {stale && seededOn && (
          <span className="block font-semibold">データが古くなっています（{formatMonthDay(seededOn)}に作成）</span>
        )}
      </p>
      <button
        type="button"
        onClick={() => void handleReset()}
        disabled={busy}
        className={
          stale
            ? 'shrink-0 rounded bg-amber-600 px-2 py-1 font-semibold text-white disabled:opacity-50'
            : 'shrink-0 px-1 py-1 underline disabled:opacity-50'
        }
      >
        {busy ? '入れ直し中…' : '入れ直す'}
      </button>
    </div>
  )
}

function AboutPanel() {
  return (
    <aside className="sticky top-8 hidden w-80 shrink-0 space-y-5 self-start text-sm text-neutral-700 md:block dark:text-neutral-300">
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">このアプリについて</h2>
        <p>
          自分が毎日使うために作った、スマホ向けの日記・体調記録アプリのデモ版です。表示しているデータはすべて架空のものです。
        </p>
      </section>
      <section className="space-y-1">
        <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">主な機能</h3>
        <ul className="list-disc space-y-0.5 pl-5">
          <li>月次：目標、習慣の達成表、体調のグラフ</li>
          <li>日次：習慣・体調ログ・睡眠日誌・出来事の記録（自動保存）</li>
          <li>理想と実際のスケジュール、読書メモ</li>
          <li>反応時間テスト（眠気の目安）</li>
        </ul>
      </section>
      <section className="space-y-1">
        <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">おすすめの触り方</h3>
        <ol className="list-decimal space-y-0.5 pl-5">
          <li>月次ページで、習慣の達成表とグラフを見る</li>
          <li>達成表の日付を押して、その日の記録を開く</li>
          <li>月次ページの ⚡ から反応時間テストを試す</li>
        </ol>
      </section>
      <section className="space-y-1">
        <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">技術</h3>
        <p>React・TypeScript・IndexedDB（Dexie）・Vitest。本番版は端末間で同期しますが、このデモでは同期しません。</p>
      </section>
      <section className="flex flex-col gap-1">
        <a className="text-blue-700 underline dark:text-blue-400" href={REPO_URL} target="_blank" rel="noreferrer">
          GitHub（ソースコード・設計の説明）
        </a>
        <a className="text-blue-700 underline dark:text-blue-400" href={PORTFOLIO_URL} target="_blank" rel="noreferrer">
          ポートフォリオ
        </a>
      </section>
    </aside>
  )
}

export default function DemoFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh md:flex md:items-start md:justify-center md:gap-10 md:bg-neutral-100 md:px-6 md:py-8 dark:md:bg-neutral-900">
      <div className="mx-auto w-full max-w-md md:mx-0 md:rounded-xl md:bg-white md:shadow-lg dark:md:bg-neutral-950">
        <DemoBanner />
        {children}
      </div>
      <AboutPanel />
    </div>
  )
}
