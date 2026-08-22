import type { DailyPageRecord } from '@/db/types'
import { callAnthropicMessages } from '@/lib/anthropicClient'

export interface WeeklyReviewSections {
  recurringMistakes: string
  improvements: string
  nextWeekFocus: string
}

const SECTION_HEADERS = {
  recurringMistakes: '## 再発ミス',
  improvements: '## 改善',
  nextWeekFocus: '## 次週重点',
} as const

function buildPrompt(weekKey: string, dailyPages: DailyPageRecord[]): string {
  const daysText = dailyPages
    .filter(
      (p) => p.highlight.trim() || p.gratitudeNotes.some((g) => g.trim()) || p.storyEntries.some((s) => s.trim()),
    )
    .map((p) => {
      const gratitude = p.gratitudeNotes.filter((g) => g.trim()).join(' / ')
      const story = p.storyEntries.filter((s) => s.trim()).join(' / ')
      return `【${p.date}】\nハイライト: ${p.highlight || '(なし)'}\n感謝: ${gratitude || '(なし)'}\nストーリー: ${story || '(なし)'}`
    })
    .join('\n\n')

  return `あなたはユーザーの週次ジャーナルを分析するアシスタントです。以下は${weekKey}週（月曜始まり）の日記の自由記述です。

${daysText || '(この週はほぼ記録がありません)'}

上記をもとに、以下の3つの見出しちょうど3つだけで、日本語で簡潔にまとめてください。それ以外の前置き・後書きは含めないでください。

${SECTION_HEADERS.recurringMistakes}
(繰り返し起きているミスや課題)

${SECTION_HEADERS.improvements}
(今週見られた改善点)

${SECTION_HEADERS.nextWeekFocus}
(来週重点的に取り組むべきこと)`
}

export class ReviewParseError extends Error {}

function parseResponse(text: string): WeeklyReviewSections {
  const headers = Object.values(SECTION_HEADERS)
  if (headers.some((h) => !text.includes(h))) {
    throw new ReviewParseError('AIの応答から3セクションを抽出できませんでした')
  }
  const extract = (header: string, nextHeader: string | undefined): string => {
    const start = text.indexOf(header) + header.length
    const end = nextHeader ? text.indexOf(nextHeader) : text.length
    return text.slice(start, end).trim()
  }
  return {
    recurringMistakes: extract(SECTION_HEADERS.recurringMistakes, SECTION_HEADERS.improvements),
    improvements: extract(SECTION_HEADERS.improvements, SECTION_HEADERS.nextWeekFocus),
    nextWeekFocus: extract(SECTION_HEADERS.nextWeekFocus, undefined),
  }
}

export async function generateWeeklyReview(
  apiKey: string,
  weekKey: string,
  dailyPages: DailyPageRecord[],
): Promise<WeeklyReviewSections> {
  const text = await callAnthropicMessages(apiKey, buildPrompt(weekKey, dailyPages))
  return parseResponse(text)
}
