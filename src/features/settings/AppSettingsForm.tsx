import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  countCustomFlagEntries,
  getAppSettings,
  renameCustomFlag,
  setCustomFlagFlags,
  updateAppSettings,
} from '@/db/appSettings'
import { downloadDataExport } from '@/db/export'
import { IS_DEMO } from '@/lib/demo'
import {
  HABIT_LIMIT_DEFAULT,
  HABIT_LIMIT_MAX,
  IMPROVEMENT_METRICS_LIMIT_DEFAULT,
  IMPROVEMENT_METRICS_LIMIT_MAX,
  SLEEP_BEDTIME_THRESHOLD_DEFAULT,
  SLEEP_WAKETIME_THRESHOLD_DEFAULT,
} from '@/lib/constants'
import { normalizeCustomFlagLabels } from '@/lib/customFlags'
import { PVT_MAX_STIMULI_OPTIONS, pvtMaxStimuliOf } from '@/lib/pvt'
import { formatHours, parseTimeToMinutes, sleepDurationMinutes } from '@/lib/sleep'
import type { CustomFlagLabel } from '@/db/types'
import { SyncSection } from './SyncSection'

interface AppSettingsFormProps {
  onBack: () => void
  onOpenImport: () => void
  onOpenLogin: (mode: 'start' | 'relogin') => void
}

const HIDDEN_ITEMS_NOTE = '上限を超える項目は一覧から非表示になります（データは保持され、上限を上げると再表示されます）'

export function AppSettingsForm({ onBack, onOpenImport, onOpenLogin }: AppSettingsFormProps) {
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const habitLimit = appSettings?.habitTrackerLimit ?? HABIT_LIMIT_DEFAULT
  const metricsLimit = appSettings?.improvementMetricsLimit ?? IMPROVEMENT_METRICS_LIMIT_DEFAULT
  const customFlagLabels = normalizeCustomFlagLabels(appSettings?.customFlagLabels)
  const bedThreshold = appSettings?.sleepBedTimeThreshold ?? SLEEP_BEDTIME_THRESHOLD_DEFAULT
  const wakeThreshold = appSettings?.sleepWakeTimeThreshold ?? SLEEP_WAKETIME_THRESHOLD_DEFAULT
  const [exporting, setExporting] = useState(false)

  const bedThresholdMinutes = parseTimeToMinutes(bedThreshold)
  const wakeThresholdMinutes = parseTimeToMinutes(wakeThreshold)
  const thresholdDurationMinutes =
    bedThresholdMinutes === wakeThresholdMinutes ? null : sleepDurationMinutes(bedThresholdMinutes, wakeThresholdMinutes)

  async function handleExport() {
    setExporting(true)
    try {
      await downloadDataExport()
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-8 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">設定</h1>
        <button type="button" onClick={onBack} className="underline">
          戻る
        </button>
      </header>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">表示件数</h2>

        <div className="space-y-1">
          <label htmlFor="habitLimit" className="text-sm font-medium text-neutral-500">
            習慣トラッカー上限
          </label>
          <select
            id="habitLimit"
            value={habitLimit}
            onChange={(e) => void updateAppSettings({ habitTrackerLimit: Number(e.target.value) })}
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          >
            {Array.from({ length: HABIT_LIMIT_MAX }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}件
              </option>
            ))}
          </select>
          <p className="text-xs text-neutral-400">{HIDDEN_ITEMS_NOTE}</p>
        </div>

        <div className="space-y-1">
          <label htmlFor="metricsLimit" className="text-sm font-medium text-neutral-500">
            改善項目上限
          </label>
          <select
            id="metricsLimit"
            value={metricsLimit}
            onChange={(e) => void updateAppSettings({ improvementMetricsLimit: Number(e.target.value) })}
            className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          >
            {Array.from({ length: IMPROVEMENT_METRICS_LIMIT_MAX }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}件
              </option>
            ))}
          </select>
          <p className="text-xs text-neutral-400">上限を下げても、既に追加済みの項目は表示され続けます（追加のみ制限されます）</p>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">体調ログの項目</h2>
        <p className="text-xs text-neutral-400">
          「あり/なし」で記録する項目です。文言・表示/非表示を自由に編集できます（最大5項目）
        </p>
        <ul className="space-y-2">
          {customFlagLabels.map((flag, i) => (
            <CustomFlagSlotRow key={i} slotIndex={i} flag={flag} />
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">睡眠の目標</h2>
        <div className="flex gap-4">
          <div className="flex-1 space-y-1">
            <label htmlFor="sleepBedTimeThreshold" className="text-xs text-neutral-500">
              入眠目標
            </label>
            <input
              id="sleepBedTimeThreshold"
              type="time"
              value={bedThreshold}
              onChange={(e) =>
                void updateAppSettings({ sleepBedTimeThreshold: e.target.value || SLEEP_BEDTIME_THRESHOLD_DEFAULT })
              }
              className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
          <div className="flex-1 space-y-1">
            <label htmlFor="sleepWakeTimeThreshold" className="text-xs text-neutral-500">
              起床目標
            </label>
            <input
              id="sleepWakeTimeThreshold"
              type="time"
              value={wakeThreshold}
              onChange={(e) =>
                void updateAppSettings({ sleepWakeTimeThreshold: e.target.value || SLEEP_WAKETIME_THRESHOLD_DEFAULT })
              }
              className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
        </div>
        <p className="text-xs text-neutral-400">
          {thresholdDurationMinutes !== null
            ? `目標睡眠時間: ${formatHours(thresholdDurationMinutes)}`
            : '入眠と起床を同じ時刻には設定できません'}
        </p>
        <p className="text-xs text-neutral-400">
          月次サマリーの表示範囲は20:00〜翌10:00です。範囲外の時刻を設定すると、閾値の目印は表示されません
        </p>
      </section>

      {/* 反応時間テスト (2026-12-16) */}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">反応テスト</h2>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={appSettings?.pvtPromptEnabled !== false}
            onChange={(e) => void updateAppSettings({ pvtPromptEnabled: e.target.checked })}
          />
          反応テストの促しを出す
        </label>
        <p className="text-xs text-neutral-400">
          スマホで、起床後・午後一・夕方以降にまだ受けていなければ知らせます。調子が悪い時期はオフにしてください
        </p>
        <div className="space-y-1 pt-2">
          <p className="text-sm">1回のテストの回数</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="1回のテストの回数">
            {PVT_MAX_STIMULI_OPTIONS.map((n) => {
              const selected = appSettings !== undefined && pvtMaxStimuliOf(appSettings.pvtMaxStimuli) === n
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={selected}
                  disabled={appSettings === undefined}
                  onClick={() => void updateAppSettings({ pvtMaxStimuli: n })}
                  className={`min-w-11 rounded border px-3 py-2 text-sm tabular-nums ${
                    selected
                      ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                      : 'border-neutral-300 dark:border-neutral-700'
                  }`}
                >
                  {n}
                </button>
              )
            })}
          </div>
          <p className="text-xs text-neutral-400">既定は10回。数字（反応した回と30秒反応しなかった回）がこの回数出たら終わります</p>
        </div>
      </section>

      <SyncSection onOpenLogin={onOpenLogin} />

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">データ管理</h2>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting}
          className="rounded border border-neutral-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-neutral-700"
        >
          {exporting ? '書き出し中...' : 'データをエクスポート'}
        </button>
        <p className="text-xs text-neutral-400">
          記録データをJSONファイルとしてダウンロードします。項目の編集など、元に戻せない変更を行う前のバックアップに使えます
        </p>
        {/* Not offered in the portfolio demo (spec ◎ポートフォリオ用のデモ版). */}
        {!IS_DEMO && (
          <>
            <button
              type="button"
              onClick={onOpenImport}
              className="rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700"
            >
              データをインポート
            </button>
            <p className="text-xs text-neutral-400">
              エクスポートしたJSONファイルから記録データを取り込みます。取り込む項目と期間を選べます
            </p>
          </>
        )}
      </section>
    </div>
  )
}

function CustomFlagSlotRow({ slotIndex, flag }: { slotIndex: number; flag: CustomFlagLabel }) {
  const [open, setOpen] = useState(false)
  const [labelInput, setLabelInput] = useState(flag.label)
  const [confirm, setConfirm] = useState<{ count: number } | null>(null)

  const trimmedInput = labelInput.trim()
  const hasChanges = trimmedInput !== flag.label.trim()

  async function handleSave() {
    if (!hasChanges) return
    const count = await countCustomFlagEntries(slotIndex)
    if (count > 0) {
      setConfirm({ count })
      return
    }
    await renameCustomFlag(slotIndex, trimmedInput, false)
    setOpen(false)
  }

  async function handleConfirm(choice: 'keep' | 'clear' | 'cancel') {
    setConfirm(null)
    if (choice === 'cancel') {
      setLabelInput(flag.label)
      return
    }
    await renameCustomFlag(slotIndex, trimmedInput, choice === 'clear')
    setOpen(false)
  }

  return (
    <li className="rounded border border-neutral-200 dark:border-neutral-800">
      <div className="flex items-center gap-2 p-3">
        <input
          type="checkbox"
          checked={flag.visible}
          disabled={flag.label.trim() === ''}
          onChange={(e) => void setCustomFlagFlags(slotIndex, { visible: e.target.checked })}
        />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
        >
          <span className="min-w-0 truncate text-sm">{flag.label || '未設定'}</span>
          <span className="shrink-0 text-xs text-neutral-400">{open ? '閉じる' : '編集'}</span>
        </button>
      </div>
      {open && (
        <div className="space-y-2 border-t border-neutral-200 p-3 dark:border-neutral-800">
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder="朝食有無、飲酒有無など"
            className="w-full rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          />
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!hasChanges}
            className="rounded bg-neutral-900 px-3 py-1.5 text-sm text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
          >
            保存
          </button>

          {confirm && (
            <div
              role="alertdialog"
              className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950"
            >
              <p>
                「{flag.label}」の記録が{confirm.count}日分あります。ラベルを変更する場合、過去のデータをどうしますか？
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleConfirm('keep')}
                  className="rounded border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700"
                >
                  データを保持してラベルのみ変更
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirm('clear')}
                  className="rounded border border-red-400 px-2 py-1 text-xs text-red-600 dark:border-red-800 dark:text-red-400"
                >
                  データを消去して変更
                </button>
                <button type="button" onClick={() => void handleConfirm('cancel')} className="rounded px-2 py-1 text-xs text-neutral-400">
                  やめる
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  )
}
