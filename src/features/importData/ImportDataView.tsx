import { useMemo, useState, type ChangeEvent, type ReactNode } from 'react'
import { db } from '@/db/schema'
import { EXPORT_TABLE_NAMES } from '@/db/export'
import { useCloudStatus } from '@/db/cloudStatus'
import type { ExportTableName } from '@/db/export'
import {
  availableDateBounds,
  datesWithData,
  dependencyWarnings,
  fullSelection,
  ImportFileError,
  isDateFilterable,
  parseImportText,
  type ImportDateRange,
  type ImportSelection,
  type ParsedImport,
} from './importData'
import { applyImport, previewImportDiff, type ImportDiff } from './applyImport'
import { RangeCalendar } from './RangeCalendar'

interface ImportDataViewProps {
  onBack: () => void
}

type Stage = 'pick' | 'configure' | 'preview' | 'applying' | 'done'

const TABLE_LABELS: Record<ExportTableName, string> = {
  habits: '習慣',
  monthlyPages: '月次ページ（目標・改善項目）',
  dailyPages: '日次記録',
  habitResults: '習慣の記録',
  appSettings: 'アプリ設定',
  schedulePatterns: 'スケジュールのパターン',
  scheduleDays: 'スケジュールの記録',
  readingNotes: '読書メモ',
  pvtSessions: '反応テスト',
  recoveryReviews: '振り返り',
}

function effectiveSelection(selection: ImportSelection, parsed: ParsedImport): ImportSelection {
  const out = { ...selection }
  for (const name of EXPORT_TABLE_NAMES) {
    if (parsed.counts[name] === 0) out[name] = false
  }
  return out
}

function Panel({ children }: { children: ReactNode }) {
  return <div className="space-y-1 rounded border border-neutral-200 p-3 text-sm dark:border-neutral-800">{children}</div>
}

export function ImportDataView({ onBack }: ImportDataViewProps) {
  const [stage, setStage] = useState<Stage>('pick')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [parsed, setParsed] = useState<ParsedImport | null>(null)
  const [selection, setSelection] = useState<ImportSelection>(fullSelection)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [range, setRange] = useState<ImportDateRange | null>(null)
  const [diff, setDiff] = useState<ImportDiff | null>(null)
  const [makeBackup, setMakeBackup] = useState(true)
  const [applied, setApplied] = useState<ImportDiff | null>(null)
  const { loggedIn } = useCloudStatus()

  const bounds = useMemo(() => (parsed ? availableDateBounds(parsed.data) : null), [parsed])
  const dataDates = useMemo(() => (parsed ? datesWithData(parsed.data) : new Set<string>()), [parsed])

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Reset so re-picking the same file after an error still fires onChange.
    e.target.value = ''
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const text = await file.text()
      const result = parseImportText(text, file.size, db.verno)
      setParsed(result)
      setSelection(fullSelection())
      setRange(null)
      setDetailsOpen(false)
      setStage('configure')
    } catch (err) {
      setError(err instanceof ImportFileError ? err.message : '読み込みに失敗しました。')
    } finally {
      setBusy(false)
    }
  }

  async function goToPreview() {
    if (!parsed) return
    setBusy(true)
    setError(null)
    try {
      const sel = effectiveSelection(selection, parsed)
      setDiff(await previewImportDiff(parsed, sel, range))
      setStage('preview')
    } catch {
      setError('取り込み内容の計算に失敗しました。')
    } finally {
      setBusy(false)
    }
  }

  async function runImport() {
    if (!parsed) return
    setBusy(true)
    setError(null)
    setStage('applying')
    try {
      const res = await applyImport({
        parsed,
        selection: effectiveSelection(selection, parsed),
        range,
        makeBackup,
      })
      setApplied(res.applied)
      setStage('done')
    } catch (err) {
      setError(err instanceof Error ? err.message : '取り込みに失敗しました。')
      setStage('preview')
    } finally {
      setBusy(false)
    }
  }

  const selectableNames = parsed ? EXPORT_TABLE_NAMES.filter((n) => parsed.counts[n] > 0) : []
  const allOn = selectableNames.length > 0 && selectableNames.every((n) => selection[n])
  const noneOn = selectableNames.every((n) => !selection[n])
  const showRangeBlock =
    !!bounds &&
    parsed !== null &&
    EXPORT_TABLE_NAMES.some((n) => isDateFilterable(n) && selection[n] && parsed.counts[n] > 0)
  const warnings = parsed ? dependencyWarnings(parsed.data, effectiveSelection(selection, parsed)) : []

  function toggleAll(on: boolean) {
    setSelection((s) => {
      const next = { ...s }
      for (const n of EXPORT_TABLE_NAMES) next[n] = on && (parsed?.counts[n] ?? 0) > 0
      return next
    })
  }

  const previewNames = parsed ? EXPORT_TABLE_NAMES.filter((n) => effectiveSelection(selection, parsed)[n]) : []
  const nothingToImport = !!diff && EXPORT_TABLE_NAMES.every((n) => diff[n].total === 0)

  return (
    <div className="flex min-h-svh flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        <header className="flex items-center justify-between">
          <h1 className="text-lg font-medium">データをインポート</h1>
          <button
            type="button"
            onClick={stage === 'done' ? () => window.location.reload() : onBack}
            disabled={stage === 'applying'}
            className="underline disabled:opacity-40"
          >
            {stage === 'done' ? '閉じる' : 'キャンセル'}
          </button>
        </header>

        {stage === 'pick' && (
          <div className="space-y-4">
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              エクスポートしたバックアップJSONを選ぶと、現在のデータに取り込みます。既定ではすべての項目・全期間を復元します。
            </p>
            {loggedIn && (
              <p className="text-xs text-amber-800 dark:text-amber-200">
                ログイン中のため、取り込んだ内容はクラウドと他の端末にも反映されます。
              </p>
            )}
            <label className="inline-block cursor-pointer rounded bg-neutral-900 px-4 py-2 text-sm text-white dark:bg-white dark:text-neutral-900">
              {busy ? '読み込み中…' : 'ファイルを選ぶ'}
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                disabled={busy}
                onChange={(e) => void handleFile(e)}
              />
            </label>
            {error && (
              <div className="space-y-2 rounded bg-red-50 px-3 py-2 text-xs text-red-900 dark:bg-red-950 dark:text-red-100">
                <p>{error}</p>
                <p className="text-red-700 dark:text-red-300">別のファイルを選び直してください。</p>
              </div>
            )}
          </div>
        )}

        {stage === 'configure' && parsed && (
          <div className="space-y-5">
            <Panel>
              <p className="font-medium">ファイルの内容</p>
              {parsed.exportedAt && (
                <p className="text-xs text-neutral-500">
                  書き出し日時: {new Date(parsed.exportedAt).toLocaleString('ja-JP')}
                </p>
              )}
              <ul className="mt-1 space-y-0.5 text-xs text-neutral-600 dark:text-neutral-300">
                {EXPORT_TABLE_NAMES.map((n) => (
                  <li key={n} className="flex justify-between">
                    <span>{TABLE_LABELS[n]}</span>
                    <span>{parsed.counts[n]}件</span>
                  </li>
                ))}
              </ul>
              {parsed.warnings.map((w) => (
                <p key={w} className="text-xs text-amber-700 dark:text-amber-300">
                  {w}
                </p>
              ))}
            </Panel>

            <details
              open={detailsOpen}
              onToggle={(e) => setDetailsOpen((e.target as HTMLDetailsElement).open)}
              className="rounded border border-neutral-200 dark:border-neutral-800"
            >
              <summary className="cursor-pointer px-3 py-2 text-sm">
                取り込む項目と期間を選ぶ（既定: すべて / 全期間）
              </summary>
              <div className="space-y-4 border-t border-neutral-200 p-3 dark:border-neutral-800">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={allOn}
                    ref={(el) => {
                      if (el) el.indeterminate = !allOn && !noneOn
                    }}
                    onChange={() => toggleAll(!allOn)}
                  />
                  すべて選択
                </label>

                <ul className="space-y-1.5">
                  {EXPORT_TABLE_NAMES.map((n) => {
                    const empty = parsed.counts[n] === 0
                    return (
                      <li key={n}>
                        <label
                          className={`flex items-center justify-between gap-2 text-sm ${
                            empty ? 'text-neutral-400' : ''
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={empty}
                              checked={!empty && selection[n]}
                              onChange={() => setSelection((s) => ({ ...s, [n]: !s[n] }))}
                            />
                            {TABLE_LABELS[n]}
                            {isDateFilterable(n) && !empty && (
                              <span className="text-[10px] text-neutral-400">期間指定の対象</span>
                            )}
                          </span>
                          <span className="text-xs text-neutral-500">{empty ? '0件' : `${parsed.counts[n]}件`}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>

                {warnings.map((w) => (
                  <p
                    key={w}
                    className="rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100"
                  >
                    {w}
                  </p>
                ))}

                {showRangeBlock && bounds && (
                  <div className="space-y-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                    <p className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                      日次記録・習慣の記録の期間
                    </p>
                    <RangeCalendar
                      min={bounds.start}
                      max={bounds.end}
                      datesWithData={dataDates}
                      value={range}
                      onChange={setRange}
                    />
                  </div>
                )}
              </div>
            </details>
          </div>
        )}

        {stage === 'preview' && parsed && diff && (
          <div className="space-y-4">
            <p className="text-sm font-medium">取り込み内容の確認</p>
            <Panel>
              {previewNames.length === 0 || nothingToImport ? (
                <p className="text-neutral-500">取り込む項目がありません。</p>
              ) : (
                <ul className="space-y-1.5">
                  {previewNames.map((n) =>
                    diff[n].total === 0 && !diff[n].skipped ? null : n === 'appSettings' ? (
                      <li key={n} className="text-xs">
                        アプリ設定（習慣・改善項目の表示上限、睡眠の目標時刻、あり/なしラベル）を、すべてファイルの内容に置き換えます。
                      </li>
                    ) : (
                      <li key={n} className="flex justify-between text-xs">
                        <span>{TABLE_LABELS[n]}</span>
                        <span>
                          新規 {diff[n].create} / 上書き {diff[n].update}
                          {diff[n].skipped ? `（期間が重なる ${diff[n].skipped} 件は取り込みません）` : ''}
                        </span>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </Panel>

            {warnings.map((w) => (
              <p
                key={w}
                className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100"
              >
                {w}
              </p>
            ))}

            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={makeBackup} onChange={(e) => setMakeBackup(e.target.checked)} className="mt-1" />
              <span>
                適用前に現在のデータをバックアップとして保存する（推奨）
                <span className="block text-xs text-neutral-500">
                  取り込み前の状態のJSONがダウンロードされ、アプリ内にも控えが残ります。
                </span>
              </span>
            </label>

            {loggedIn && (
              <p className="text-xs text-neutral-500">
                誤ったインポートで増えた行は、バックアップを取り込み直しても消えません。
              </p>
            )}

            <p className="rounded bg-neutral-100 px-3 py-2 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
              取り込み中はページを閉じたり再読み込みしたりしないでください。
            </p>

            {error && (
              <div className="rounded bg-red-50 px-3 py-2 text-xs text-red-900 dark:bg-red-950 dark:text-red-100">
                {error}
              </div>
            )}
          </div>
        )}

        {stage === 'applying' && (
          <div className="space-y-2 py-10 text-center text-sm text-neutral-600 dark:text-neutral-300">
            <p>取り込んでいます…</p>
            <p className="text-xs">ページを閉じたり再読み込みしたりしないでください。</p>
          </div>
        )}

        {stage === 'done' && applied && (
          <div className="space-y-4">
            <div className="rounded bg-emerald-50 px-3 py-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
              <p className="font-medium">インポートが完了しました。</p>
              <ul className="mt-2 space-y-1 text-xs">
                {EXPORT_TABLE_NAMES.map((n) =>
                  applied[n].total === 0 && !applied[n].skipped ? null : (
                    <li key={n} className="flex justify-between">
                      <span>{TABLE_LABELS[n]}</span>
                      <span>
                        新規 {applied[n].create} / 上書き {applied[n].update}
                        {applied[n].skipped ? `（期間が重なる ${applied[n].skipped} 件は取り込みませんでした）` : ''}
                      </span>
                    </li>
                  ),
                )}
              </ul>
              {makeBackup && (
                <p className="mt-2 text-xs">適用前のバックアップを保存しました（ダウンロードフォルダ）。</p>
              )}
            </div>
          </div>
        )}
      </div>

      <footer className="sticky bottom-0 border-t border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950">
        {stage === 'configure' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void goToPreview()}
            className="w-full rounded bg-neutral-900 py-2.5 text-sm text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
          >
            次へ
          </button>
        )}
        {stage === 'preview' && loggedIn && (
          // The run button is pinned here, so the warning sits right above it
          // inside the footer rather than at the end of the scrolled body (段階④).
          <p className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            ログイン中のため、取り込んだ内容はクラウドと他の端末にも反映されます。古いバックアップを取り込むと、両方で該当する日が古い内容に戻ります。
          </p>
        )}
        {stage === 'preview' && (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setStage('configure')}
              className="flex-1 rounded border border-neutral-300 py-2.5 text-sm disabled:opacity-40 dark:border-neutral-700"
            >
              戻る
            </button>
            <button
              type="button"
              disabled={busy || nothingToImport}
              onClick={() => void runImport()}
              className="flex-1 rounded bg-neutral-900 py-2.5 text-sm text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
            >
              インポートを実行
            </button>
          </div>
        )}
        {stage === 'done' && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full rounded bg-neutral-900 py-2.5 text-sm text-white dark:bg-white dark:text-neutral-900"
          >
            完了
          </button>
        )}
      </footer>
    </div>
  )
}
