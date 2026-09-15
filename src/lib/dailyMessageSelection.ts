import type { DailyMessage } from './dailyMessages'

// djb2文字列ハッシュ。日付文字列("YYYY-MM-DD")を決定的にインデックスへ変換する
// ためだけの用途で、暗号的な強度は不要。同じ入力には常に同じ出力を返す。
function hashString(value: string): number {
  let hash = 5381
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 33) ^ value.charCodeAt(i)
  }
  return hash >>> 0
}

function candidateIndex(dateStr: string, poolLength: number): number {
  return hashString(dateStr) % poolLength
}

// dateStrに対して表示すべき文言を1件選ぶ純粋関数。前日確定分のID
// (lastShownId)と一致する場合は次点にずらし、連日での重複表示を避ける。
// lastShownIdがmessages内に存在しない(文言プールの編集で消えた/未設定)場合は
// 「前回なし」と同じ扱いにし、そのままハッシュ候補を採用する(呼び出し元である
// 月次ページのクラッシュを防ぐためのフォールバック)。
export function pickDailyMessage(
  dateStr: string,
  messages: DailyMessage[],
  lastShownId: string | undefined,
): DailyMessage {
  const index = candidateIndex(dateStr, messages.length)
  const candidate = messages[index]
  const lastStillExists = lastShownId !== undefined && messages.some((m) => m.id === lastShownId)
  if (!lastStillExists || candidate.id !== lastShownId) {
    return candidate
  }
  return messages[(index + 1) % messages.length]
}
