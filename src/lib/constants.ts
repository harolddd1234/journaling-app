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
export const CUSTOM_FLAG_COUNT = 5
export const SLEEP_BEDTIME_THRESHOLD_DEFAULT = '00:00'
export const SLEEP_WAKETIME_THRESHOLD_DEFAULT = '07:00'
// The day the 睡眠の質 anchors (1とても悪い〜5とても良い and the 「?」 note)
// started showing. Fixed in code, not written per device, so two devices or an
// import can't move it (spec 更新履歴 2026-12-16). Exported in the backup's
// appSettings row as sleepQualityAnchorsSince. Set to the release date.
export const SLEEP_QUALITY_ANCHORS_SINCE = '2026-12-16'
// The day those anchors moved into the 「i」 icon (shown only when opened), so
// they stopped being visible every day (spec 更新履歴 2026-12-16「日次ページの
// 見直し」). Same handling as above: exported as sleepQualityAnchorsHiddenSince.
// Set to the release date.
export const SLEEP_QUALITY_ANCHORS_HIDDEN_SINCE = '2026-12-16'

// 不調日モードと振り返り (spec 更新履歴 2026-12-29): the day the feature
// shipped. Runs of page-less days only count as a 不調期間 from this day on
// (periods with a 不調日モード day count whatever the date). A code constant,
// like SLEEP_QUALITY_ANCHORS_SINCE, so devices and imports can never disagree.
export const RECOVERY_GAP_SINCE = '2026-12-29'
