import { useState } from 'react'
import type { ReadingNoteRecord } from '@/db/types'
import { buildReadingReport } from '@/lib/readingNotes'
import { todayStr } from '@/lib/date'
import { READING_RECEIVING_NOTE } from '@/db/initialPull'

// 読書メモのレポート (spec ◎読書メモ). Counts only; no streaks, yearly targets
// or rates (進捗可視化ルール). Bars are plain CSS, like the other summaries.
export function ReadingReportView({ notes, receiving }: { notes: readonly ReadingNoteRecord[]; receiving: boolean }) {
  const today = todayStr()
  const thisYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const report = buildReadingReport(notes, year, today)

  if (report.finishedAllTime === 0) {
    return (
      <div className="space-y-3 py-8 text-center text-sm text-neutral-500">
        <p>{receiving ? READING_RECEIVING_NOTE : '読み終えた本がここに並びます。'}</p>
        {report.reading > 0 && <p>いま読書中 {report.reading}冊</p>}
      </div>
    )
  }

  const maxMonth = Math.max(1, ...report.byMonth)
  const maxGenre = Math.max(1, ...report.byGenre.map((g) => g.count))
  const average = Math.round(report.monthlyAverage * 10) / 10

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-center gap-6">
        <button
          type="button"
          onClick={() => setYear((y) => y - 1)}
          disabled={year <= report.firstYear}
          aria-label="前の年"
          className="-m-2 p-2 disabled:opacity-30"
        >
          ‹
        </button>
        <span className="text-sm font-medium">{year}年</span>
        <button
          type="button"
          onClick={() => setYear((y) => y + 1)}
          disabled={year >= thisYear}
          aria-label="次の年"
          className="-m-2 p-2 disabled:opacity-30"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <Tile label="読了" value={`${report.finished}冊`} />
        <Tile label="月平均" value={`${average}冊`} />
        <Tile label="いま読書中" value={`${report.reading}冊`} />
      </div>

      {report.finished === 0 ? (
        <p className="text-center text-sm text-neutral-400">この年の読了はまだありません。</p>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-sm font-medium text-neutral-500">読書ペース（月ごとの読了数）</h2>
            <div className="flex h-28 items-end gap-1 border-b border-neutral-300 dark:border-neutral-700">
              {report.byMonth.map((count, i) => (
                <div key={i} className="flex h-full flex-1 flex-col items-center justify-end">
                  {count > 0 && (
                    <>
                      <span className="text-[10px] text-neutral-500">{count}</span>
                      <span
                        className="block w-full rounded-t bg-neutral-700 dark:bg-neutral-300"
                        style={{ height: `${(count / maxMonth) * 80}%` }}
                      />
                    </>
                  )}
                </div>
              ))}
            </div>
            <div className="flex gap-1 text-center text-[10px] text-neutral-400">
              {report.byMonth.map((_, i) => (
                <span key={i} className="flex-1">
                  {i + 1}
                </span>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-medium text-neutral-500">ジャンルの傾向（読了数）</h2>
            <ul className="space-y-1.5">
              {report.byGenre.map((g) => (
                <li key={g.genre} className="flex items-center gap-2 text-xs">
                  <span className="w-20 shrink-0 truncate">{g.genre}</span>
                  <span className="h-3 flex-1">
                    <span
                      className="block h-full rounded-r bg-neutral-700 dark:bg-neutral-300"
                      style={{ width: `${(g.count / maxGenre) * 100}%` }}
                    />
                  </span>
                  <span className="w-6 text-right text-neutral-500">{g.count}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <p className="text-center text-xs text-neutral-400">全期間の読了: {report.finishedAllTime}冊</p>
    </div>
  )
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-neutral-200 py-2 dark:border-neutral-800">
      <div className="text-[11px] text-neutral-500">{label}</div>
      <div className="text-base font-medium">{value}</div>
    </div>
  )
}
