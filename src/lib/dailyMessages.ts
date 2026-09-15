export interface DailyMessage {
  id: string
  text: string
}

// Step1（曜日を問わないランダム表示）向けの文言プール。日付ごとの決定的な選定は
// dailyMessageSelection.ts が担う。id は配列インデックスではなく安定した文字列と
// し、並べ替え・追加・削除しても既存の保存済みID（appSettings.lastDailyMessageId）
// が別の文言を指してしまわないようにする。
export const DAILY_MESSAGES: DailyMessage[] = [
  { id: 'msg-01', text: '今日も一歩、それで十分。' },
  { id: 'msg-02', text: '小さく始めて、続けよう。' },
  { id: 'msg-03', text: 'できたことに目を向けよう。' },
  { id: 'msg-04', text: '焦らず、自分のペースで。' },
  { id: 'msg-05', text: '今日のあなたを応援しています。' },
  { id: 'msg-06', text: 'まずは一行、書いてみよう。' },
  { id: 'msg-07', text: '完璧じゃなくていい、今日も一歩。' },
  { id: 'msg-08', text: 'ゆっくりでも、進めば前進。' },
  { id: 'msg-09', text: '今日という日を、大切に。' },
  { id: 'msg-10', text: '気負わず、肩の力を抜いて。' },
  { id: 'msg-11', text: '昨日の自分より、今日の自分。' },
  { id: 'msg-12', text: '小さな一歩が、未来をつくる。' },
  { id: 'msg-13', text: '今この瞬間を、大事に。' },
  { id: 'msg-14', text: 'できる範囲で、大丈夫。' },
  { id: 'msg-15', text: '今日も自分にお疲れさま。' },
  { id: 'msg-16', text: '一呼吸おいて、はじめよう。' },
  { id: 'msg-17', text: '続けていることが、もう素晴らしい。' },
  { id: 'msg-18', text: '今日のひとことを、書いてみよう。' },
  { id: 'msg-19', text: 'がんばりすぎず、ゆるやかに。' },
  { id: 'msg-20', text: '今日という一日に、乾杯。' },
]
