export const HABIT_LIMIT_DEFAULT = 5
export const HABIT_LIMIT_MAX = 10
export const IMPROVEMENT_METRICS_LIMIT_DEFAULT = 3
export const IMPROVEMENT_METRICS_LIMIT_MAX = 10
export const MAX_TOP_GOALS = 3
// 「今日を除いた」連続未記録日数のしきい値。バナー表示条件は
//   (最終ハイライトからの経過日数 - 1) >= REMINDER_THRESHOLD_DAYS
// ＝ 実質「最終ハイライトから3日以上あいた」とき。「ひとこと」をその日の
// まとめとして翌日に書く運用で記録ラグが常時1日あるため、当日＋前日だけの
// 未記録（経過日数2）では出さない。
export const REMINDER_THRESHOLD_DAYS = 2
export const ANTHROPIC_MODEL = 'claude-haiku-4-5'
export const ANTHROPIC_MAX_TOKENS = 1024
export const MIN_WEEKLY_CONTENT_LENGTH = 20
export const CUSTOM_FLAG_COUNT = 5
export const SLEEP_BEDTIME_THRESHOLD_DEFAULT = '00:00'
export const SLEEP_WAKETIME_THRESHOLD_DEFAULT = '07:00'
