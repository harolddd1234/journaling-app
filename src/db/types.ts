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

export interface Kpt {
  keep: string[]
  problem: string[]
  try: string[]
}

export interface HealthLog {
  moodScore: number | undefined
  sleepQuality: number | undefined
  morningCondition: number | undefined
  motivation: number | undefined
  bedTime: string | undefined
  wakeTime: string | undefined
}

export interface DailyPageRecord {
  date: string
  highlight: string
  kpt: Kpt
  moodScore?: number
  sleepQuality?: number
  morningCondition?: number
  motivation?: number
  bedTime?: string
  wakeTime?: string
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
