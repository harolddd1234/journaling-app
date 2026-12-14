import { useLayoutEffect, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getReadingNotes } from '@/db/readingNotes'
import { finishedLabel, READING_SORT_OPTIONS, sortReadingNotes, type ReadingSort } from '@/lib/readingNotes'
import { ReadingReportView } from './ReadingReportView'
import { READING_RECEIVING_NOTE, useReceivingTable } from '@/db/initialPull'

export type ReadingTab = 'list' | 'report'

interface ReadingNotesPageProps {
  tab: ReadingTab
  onChangeTab: (tab: ReadingTab) => void
  sort: ReadingSort
  onChangeSort: (sort: ReadingSort) => void
  /** Scroll position to restore when coming back from a note (ignored for 更新順). */
  restoreScrollY: number
  /** null = new note. scrollY is where the list was, for coming back. */
  onOpenNote: (id: string | null, scrollY: number) => void
  onBack: () => void
}

// 読書メモ (spec ◎読書メモ): one screen with the list and the report. Tab, sort
// and scroll position live in App so coming back from a note keeps them.
export function ReadingNotesPage({
  tab,
  onChangeTab,
  sort,
  onChangeSort,
  restoreScrollY,
  onOpenNote,
  onBack,
}: ReadingNotesPageProps) {
  const notes = useLiveQuery(() => getReadingNotes(), [])
  const restoredRef = useRef(false)
  // Right after an upgrade the notes may not have arrived from the cloud yet.
  const receiving = useReceivingTable('readingNotes', notes?.length)

  // Once, when the list first renders. Under 更新順 the note just edited moved
  // to the top, so the old position would show other books: go to the top.
  useLayoutEffect(() => {
    if (notes === undefined || restoredRef.current) return
    restoredRef.current = true
    window.scrollTo(0, tab === 'list' && sort !== 'updated' ? restoreScrollY : 0)
  }, [notes, tab, sort, restoreScrollY])

  const thisYear = new Date().getFullYear()
  const sorted = notes ? sortReadingNotes(notes, sort) : []

  return (
    <div className="space-y-4 p-4 pb-28">
      <header className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="-m-2 p-2 text-sm underline">
          戻る
        </button>
        <h1 className="text-base font-medium">読書メモ</h1>
        <span className="w-8" aria-hidden="true" />
      </header>

      <div role="tablist" className="grid grid-cols-2 rounded border border-neutral-300 p-0.5 text-sm dark:border-neutral-700">
        {(
          [
            ['list', '一覧'],
            ['report', 'レポート'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => {
              onChangeTab(value)
              window.scrollTo(0, 0)
            }}
            className={`rounded py-1.5 ${
              tab === value ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900' : 'text-neutral-500'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {notes === undefined ? (
        <p className="text-sm text-neutral-500">読み込み中...</p>
      ) : tab === 'report' ? (
        <ReadingReportView notes={notes} receiving={receiving} />
      ) : (
        <>
          <div className="flex items-center justify-between text-sm">
            <label className="flex items-center gap-2 text-neutral-500">
              並び
              <select
                value={sort}
                onChange={(e) => onChangeSort(e.target.value as ReadingSort)}
                className="rounded border border-neutral-300 bg-transparent px-2 py-1 text-neutral-900 dark:border-neutral-700 dark:text-neutral-100"
              >
                {READING_SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {!receiving && <span className="text-neutral-400">{notes.length}冊</span>}
          </div>

          {sorted.length === 0 ? (
            <p className="py-8 text-center text-sm text-neutral-500">
              {receiving ? READING_RECEIVING_NOTE : '読み始めた本を［＋ 追加］から記録できます。'}
            </p>
          ) : (
            <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {sorted.map((n) => {
                const sub = [n.author, n.genre].filter(Boolean).join(' · ')
                const done = n.progress >= 100
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => onOpenNote(n.id, window.scrollY)}
                      className="block w-full space-y-1 py-3 text-left"
                    >
                      <span className="block truncate text-sm font-medium">{n.title}</span>
                      {sub && <span className="block truncate text-xs text-neutral-500">{sub}</span>}
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 overflow-hidden rounded bg-neutral-200 dark:bg-neutral-800">
                          <span
                            className="block h-full bg-neutral-700 dark:bg-neutral-300"
                            style={{ width: `${n.progress}%` }}
                          />
                        </span>
                        <span className="w-24 text-right text-xs text-neutral-500">
                          {done ? finishedLabel(n.finishedDate, thisYear) : `${n.progress}%`}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          <div
            className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md px-4 pt-2"
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            <button
              type="button"
              onClick={() => onOpenNote(null, window.scrollY)}
              className="w-full rounded bg-neutral-900 py-3 text-white shadow-lg dark:bg-white dark:text-neutral-900"
            >
              ＋ 追加
            </button>
          </div>
        </>
      )}
    </div>
  )
}
