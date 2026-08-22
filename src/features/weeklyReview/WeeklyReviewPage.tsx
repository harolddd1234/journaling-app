import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getApiKey } from '@/db/apiKeySettings'
import { getDailyPagesInRange } from '@/db/dailyPages'
import { getReviewInsight, saveReviewInsight } from '@/db/reviewInsights'
import type { DailyPageRecord } from '@/db/types'
import { addWeeks, getWeekEndDate, getWeekStartDate } from '@/lib/week'
import { MIN_WEEKLY_CONTENT_LENGTH } from '@/lib/constants'
import { AnthropicApiError } from '@/lib/anthropicClient'
import { generateWeeklyReview, ReviewParseError } from './generateWeeklyReview'
import { ApiKeySettingsModal } from './ApiKeySettingsModal'
import { WeeklyReviewForm } from './WeeklyReviewForm'

interface WeeklyReviewPageProps {
  weekKey: string
  onChangeWeek: (weekKey: string) => void
  onOpenMonthly: () => void
}

function totalContentLength(pages: DailyPageRecord[]): number {
  return pages.reduce(
    (sum, p) =>
      sum + p.highlight.trim().length + p.gratitudeNotes.join('').trim().length + p.storyEntries.join('').trim().length,
    0,
  )
}

function apiErrorMessage(e: AnthropicApiError): string {
  if (e.status === 'network') return 'ネットワークに接続できませんでした。'
  if (e.status === 401) return 'APIキーが無効です。設定を確認してください。'
  if (e.status === 429) return 'リクエストが混み合っています。しばらく待ってから再試行してください。'
  return `エラーが発生しました（${e.status}）。`
}

export function WeeklyReviewPage({ weekKey, onChangeWeek, onOpenMonthly }: WeeklyReviewPageProps) {
  const apiKey = useLiveQuery(() => getApiKey(), [])
  const insight = useLiveQuery(() => getReviewInsight(weekKey), [weekKey])
  const dailyPages = useLiveQuery(
    () => getDailyPagesInRange(getWeekStartDate(weekKey), getWeekEndDate(weekKey)),
    [weekKey],
  )

  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<{ message: string } | null>(null)
  const [modalOpen, setModalOpen] = useState(false)

  if (apiKey === undefined || insight === undefined || dailyPages === undefined) {
    return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  }

  const isSparse = totalContentLength(dailyPages) < MIN_WEEKLY_CONTENT_LENGTH

  async function handleGenerate() {
    if (!apiKey) return
    setGenerating(true)
    setError(null)
    try {
      const sections = await generateWeeklyReview(apiKey, weekKey, dailyPages ?? [])
      await saveReviewInsight(weekKey, {
        ...sections,
        edited: false,
        generatedAt: new Date().toISOString(),
      })
    } catch (e) {
      const message =
        e instanceof AnthropicApiError
          ? apiErrorMessage(e)
          : e instanceof ReviewParseError
            ? 'AIの応答を解析できませんでした。もう一度お試しください。'
            : '予期しないエラーが発生しました。'
      setError({ message })
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="space-y-6 p-4">
      {generating && <div className="fixed inset-0 z-10" aria-hidden="true" />}

      <header className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => onChangeWeek(addWeeks(weekKey, -1))}
          aria-label="前週"
          disabled={generating}
        >
          ←
        </button>
        <h1 className="text-lg font-medium">{weekKey}</h1>
        <button
          type="button"
          onClick={() => onChangeWeek(addWeeks(weekKey, 1))}
          aria-label="次週"
          disabled={generating}
        >
          →
        </button>
      </header>

      <button type="button" onClick={onOpenMonthly} className="text-sm underline">
        月次ページへ
      </button>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-neutral-500">週次レビュー</h2>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          disabled={generating}
          className="text-xs text-neutral-400 underline"
        >
          APIキー設定
        </button>
      </div>

      {apiKey === null ? (
        <div className="space-y-3 rounded border border-neutral-300 p-4 text-sm dark:border-neutral-700">
          <p>週次レビューのAI要約には、外部AI（Anthropic）のAPIキー設定が必要です。</p>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="rounded bg-neutral-900 px-3 py-1 text-sm text-white dark:bg-white dark:text-neutral-900"
          >
            APIキーを設定する
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {isSparse && (
            <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              この週は記録が少なく、要約の精度が低くなる可能性があります。
            </p>
          )}

          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={generating}
            className="w-full rounded bg-neutral-900 py-2 text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
          >
            {generating ? '生成中…' : insight ? '再生成する' : '生成する'}
          </button>

          {error && (
            <div className="space-y-2 rounded bg-red-50 px-3 py-2 text-xs text-red-900 dark:bg-red-950 dark:text-red-100">
              <p>{error.message}</p>
              <button type="button" onClick={() => void handleGenerate()} className="underline">
                再試行
              </button>
            </div>
          )}

          {insight && (
            <WeeklyReviewForm key={`${weekKey}_${insight.generatedAt}`} weekKey={weekKey} insight={insight} />
          )}
        </div>
      )}

      <ApiKeySettingsModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  )
}
