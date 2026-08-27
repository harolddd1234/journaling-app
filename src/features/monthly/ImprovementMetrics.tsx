import { useState } from 'react'
import { updateImprovementMetrics } from '@/db/monthlyPages'
import type { ImprovementMetric, MonthlyPageRecord } from '@/db/types'

interface ImprovementMetricsProps {
  monthId: string
  monthlyPage: MonthlyPageRecord
  metricsLimit: number
}

export function ImprovementMetrics({ monthId, monthlyPage, metricsLimit }: ImprovementMetricsProps) {
  const { improvementMetrics } = monthlyPage

  function addMetric() {
    if (improvementMetrics.length >= metricsLimit) return
    const metric: ImprovementMetric = { id: crypto.randomUUID(), label: '', value: '' }
    void updateImprovementMetrics(monthId, [...improvementMetrics, metric])
  }

  function patchMetric(id: string, patch: Partial<ImprovementMetric>) {
    void updateImprovementMetrics(
      monthId,
      improvementMetrics.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    )
  }

  function removeMetric(id: string) {
    void updateImprovementMetrics(
      monthId,
      improvementMetrics.filter((m) => m.id !== id),
    )
  }

  return (
    <div className="space-y-2">
      <h2 className="text-sm font-medium text-neutral-500">
        改善項目（{improvementMetrics.length}/{metricsLimit}・任意・月末にまとめてでOK。例: 体重、睡眠時間）
      </h2>
      <ul className="space-y-1">
        {improvementMetrics.map((metric) => (
          <MetricRow key={metric.id} metric={metric} onPatch={patchMetric} onRemove={removeMetric} />
        ))}
      </ul>
      {improvementMetrics.length < metricsLimit && (
        <button type="button" onClick={addMetric} className="text-sm text-neutral-500 underline">
          + 項目を追加
        </button>
      )}
    </div>
  )
}

interface MetricRowProps {
  metric: ImprovementMetric
  onPatch: (id: string, patch: Partial<ImprovementMetric>) => void
  onRemove: (id: string) => void
}

// Same reasoning as HabitSlot: local state seeded once, never re-synced from
// the live-query-derived prop, so typing doesn't race the async DB round trip.
function MetricRow({ metric, onPatch, onRemove }: MetricRowProps) {
  const [label, setLabel] = useState(metric.label)
  const [value, setValue] = useState(metric.value)

  return (
    <li className="flex gap-2">
      <input
        type="text"
        value={label}
        onChange={(e) => {
          setLabel(e.target.value)
          onPatch(metric.id, { label: e.target.value })
        }}
        placeholder="項目名"
        className="w-32 rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          onPatch(metric.id, { value: e.target.value })
        }}
        placeholder="値"
        className="flex-1 rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
      />
      <button
        type="button"
        onClick={() => onRemove(metric.id)}
        className="text-xs text-neutral-400 hover:text-neutral-600"
      >
        削除
      </button>
    </li>
  )
}
