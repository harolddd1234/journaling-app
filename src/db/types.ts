export interface HabitRecord {
  habitId: string
  sortOrder: number
  name: string
  category: string
  attackCriteria: string
  defenseCriteria: string
  active: boolean
}

export interface GoalItem {
  id: string
  text: string
}

export interface ImprovementMetric {
  id: string
  label: string
  value: string
}

export interface MonthlyPageRecord {
  monthId: string
  goals: GoalItem[]
  topGoalIds: string[]
  improvementMetrics: ImprovementMetric[]
  updatedAt: string
}

export interface HealthLog {
  moodScore: number | undefined
  sleepQuality: number | undefined
  morningCondition: number | undefined
  motivation: number | undefined
  customFlags: (boolean | undefined)[]
  bedTime: string | undefined
  wakeTime: string | undefined
  activityStartMinutes: number | undefined
}

export interface DailyPageRecord {
  date: string
  highlight: string
  gratitudeNotes: string[]
  storyEntries: string[]
  moodScore?: number
  sleepQuality?: number
  morningCondition?: number
  motivation?: number
  customFlags?: (boolean | undefined)[]
  bedTime?: string
  wakeTime?: string
  activityStartMinutes?: number
  updatedAt: string
}

export type HabitResultStatus = 'ATTACK' | 'DEFENSE'

export interface HabitResultRecord {
  id: string
  date: string
  habitId: string
  status: HabitResultStatus
  memo?: string
}

export type ReviewPeriodType = 'WEEKLY'

export interface ReviewInsightRecord {
  insightId: string
  periodType: ReviewPeriodType
  periodKey: string
  recurringMistakes: string
  improvements: string
  nextWeekFocus: string
  generatedAt: string
  edited: boolean
}

export interface ApiKeySettingsRecord {
  id: 'anthropic'
  apiKey: string
  updatedAt: string
}

export interface CustomFlagLabel {
  label: string
  visible: boolean
}

export interface AppSettingsRecord {
  id: 'app'
  habitTrackerLimit: number
  improvementMetricsLimit: number
  customFlagLabels: CustomFlagLabel[]
  sleepBedTimeThreshold: string
  sleepWakeTimeThreshold: string
  updatedAt: string
}
