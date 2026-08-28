import { db } from './schema'

// apiKeySettings is deliberately excluded: it holds the user's Anthropic API
// key, which should not end up inside a backup file that might be shared or
// stored elsewhere.
export async function exportAllData(): Promise<Record<string, unknown[]>> {
  const [habits, monthlyPages, dailyPages, habitResults, reviewInsights, appSettings] = await Promise.all([
    db.habits.toArray(),
    db.monthlyPages.toArray(),
    db.dailyPages.toArray(),
    db.habitResults.toArray(),
    db.reviewInsights.toArray(),
    db.appSettings.toArray(),
  ])
  return { habits, monthlyPages, dailyPages, habitResults, reviewInsights, appSettings }
}

export async function downloadDataExport(): Promise<void> {
  const data = await exportAllData()
  const json = JSON.stringify(data, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const dateStr = new Date().toISOString().slice(0, 10)
  const a = document.createElement('a')
  a.href = url
  a.download = `journaling-app-backup-${dateStr}.json`
  a.click()
  URL.revokeObjectURL(url)
}
