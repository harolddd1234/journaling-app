import { useLiveQuery } from 'dexie-react-hooks'
import { getAppSettings, updateAppSettings } from '@/db/appSettings'
import {
  HABIT_LIMIT_DEFAULT,
  HABIT_LIMIT_MAX,
  IMPROVEMENT_METRICS_LIMIT_DEFAULT,
  IMPROVEMENT_METRICS_LIMIT_MAX,
} from '@/lib/constants'

interface AppSettingsFormProps {
  onBack: () => void
}

const HIDDEN_ITEMS_NOTE = '上限を超える項目は一覧から非表示になります（データは保持され、上限を上げると再表示されます）'

export function AppSettingsForm({ onBack }: AppSettingsFormProps) {
  const appSettings = useLiveQuery(() => getAppSettings(), [])
  const habitLimit = appSettings?.habitTrackerLimit ?? HABIT_LIMIT_DEFAULT
  const metricsLimit = appSettings?.improvementMetricsLimit ?? IMPROVEMENT_METRICS_LIMIT_DEFAULT
  const medicationTrackingEnabled = appSettings?.medicationTrackingEnabled ?? true

  return (
    <div className="space-y-6 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-medium">設定</h1>
        <button type="button" onClick={onBack} className="underline">
          戻る
        </button>
      </header>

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

      <div className="flex items-center gap-2">
        <input
          id="medicationTrackingEnabled"
          type="checkbox"
          checked={medicationTrackingEnabled}
          onChange={(e) => void updateAppSettings({ medicationTrackingEnabled: e.target.checked })}
        />
        <label htmlFor="medicationTrackingEnabled" className="text-sm font-medium text-neutral-500">
          服薬有無を体調ログに表示する
        </label>
      </div>
    </div>
  )
}
