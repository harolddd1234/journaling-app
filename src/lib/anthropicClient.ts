// ============================================================================
// 【アーキテクチャ上の意図的な例外】
// このファイルは本アプリで唯一、外部（Anthropic API）へネットワーク通信を行う
// コード。他の全機能は「認証なし・サーバー通信なし・完全ローカル」だが、
// 週次レビュー自動生成機能は例外としてユーザー自身のAnthropic APIキーを使い
// ブラウザから直接 https://api.anthropic.com を呼び出す。
// - APIキーはユーザー自身が用意し、IndexedDB（apiKeySettingsストア）に平文
//   保存される。バックエンドを持たない設計上、これ以上安全な保管方法はない。
// - ブラウザの開発者ツール・ネットワークタブから誰でもこのキーを閲覧できる。
//   ユーザー自身のキー・ユーザー自身の同意（生成ボタン押下）を前提に許容する。
// - 生成ボタンを押した時のみ呼び出される（自動送信は一切行わない）。
// 詳細は docs/app_specification.md の更新履歴（2026-08-15）を参照。
// ============================================================================

import { ANTHROPIC_MAX_TOKENS, ANTHROPIC_MODEL } from './constants'

export class AnthropicApiError extends Error {
  readonly status: number | 'network'

  constructor(status: number | 'network', message: string) {
    super(message)
    this.name = 'AnthropicApiError'
    this.status = status
  }
}

export async function callAnthropicMessages(apiKey: string, userPrompt: string): Promise<string> {
  let response: Response
  try {
    response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: ANTHROPIC_MODEL,
        max_tokens: ANTHROPIC_MAX_TOKENS,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    })
  } catch {
    throw new AnthropicApiError('network', 'ネットワークに接続できませんでした')
  }

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const message =
      body && typeof body === 'object' && 'error' in body
        ? ((body as { error?: { message?: string } }).error?.message ?? response.statusText)
        : response.statusText
    throw new AnthropicApiError(response.status, message)
  }

  const data = (await response.json()) as { content: { text: string }[] }
  return data.content[0].text
}
