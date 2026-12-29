import { useRoughPeriods } from '@/hooks/useRoughPeriods'
import { allUncoveredChunks, formatSpan, type DateSpan } from '@/lib/roughPeriods'

interface RecoveryReviewListPageProps {
  onBack: () => void
  onWrite: (chunk: DateSpan) => void
  onOpen: (id: string) => void
}

/** 振り返りの一覧 (spec 更新履歴 2026-12-29「振り返りの一覧」). No count badges anywhere. */
export function RecoveryReviewListPage({ onBack, onWrite, onOpen }: RecoveryReviewListPageProps) {
  const state = useRoughPeriods()
  if (!state) return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  const { periods, reviews, today } = state
  const open = allUncoveredChunks(periods, reviews)
  const written = [...reviews].sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1))

  return (
    <div className="space-y-6 p-4 pb-16">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="-mx-2 min-h-11 px-2 text-sm text-neutral-500">
          ← 戻る
        </button>
      </div>
      <h1 className="text-lg font-medium">振り返り</h1>

      {open.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-neutral-500">ふり返れる期間</h2>
          <ul className="space-y-2">
            {open.map((c) => (
              <li
                key={`${c.start}:${c.end}`}
                className="flex items-center justify-between gap-2 rounded border border-neutral-300 px-3 py-1 dark:border-neutral-700"
              >
                <span className="text-sm">{formatSpan(c, today)}</span>
                <button type="button" onClick={() => onWrite(c)} className="min-h-11 px-2 text-sm underline underline-offset-4">
                  書く
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-neutral-500">書いた振り返り</h2>
        {written.length === 0 ? (
          <p className="text-sm text-neutral-500">まだありません。</p>
        ) : (
          <ul className="space-y-3">
            {written.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onOpen(r.id)}
                  className="w-full space-y-1 rounded border border-neutral-300 px-3 py-2 text-left dark:border-neutral-700"
                >
                  <span className="block text-xs text-neutral-500">{formatSpan({ start: r.periodStart, end: r.periodEnd }, today)}</span>
                  {r.nextTime && <span className="line-clamp-3 block text-sm font-medium">次にやること: {r.nextTime}</span>}
                  {r.recoveryTriggers && (
                    <span className="line-clamp-3 block text-sm text-neutral-600 dark:text-neutral-300">
                      戻ったきっかけ: {r.recoveryTriggers}
                    </span>
                  )}
                  <span className="block text-right text-xs text-neutral-500 underline underline-offset-4">開く</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
