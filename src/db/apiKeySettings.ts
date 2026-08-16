import { db } from './schema'

const SETTINGS_ID = 'anthropic' as const

// nullは「未設定」という正常な状態、undefinedはuseLiveQueryの読み込み中。
export async function getApiKey(): Promise<string | null> {
  const record = await db.apiKeySettings.get(SETTINGS_ID)
  return record?.apiKey ?? null
}

export async function saveApiKey(apiKey: string): Promise<void> {
  await db.apiKeySettings.put({ id: SETTINGS_ID, apiKey, updatedAt: new Date().toISOString() })
}

export async function clearApiKey(): Promise<void> {
  await db.apiKeySettings.delete(SETTINGS_ID)
}
