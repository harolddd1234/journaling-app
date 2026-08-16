import { addDays, todayStr } from './date'

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

// ISO 8601週番号（月曜始まり、第1週=1月4日を含む週）。calendarDayDiffと同様に
// UTCで計算し、ローカルタイムゾーンのDST境界による誤差を避ける。
export function getWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  const dayNum = (date.getUTCDay() + 6) % 7 // 月=0 ... 日=6
  date.setUTCDate(date.getUTCDate() - dayNum + 3) // その週の木曜日
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4))
  const firstThursdayDayNum = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstThursdayDayNum + 3)
  const weekNum = 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86400000))
  return `${date.getUTCFullYear()}-W${pad2(weekNum)}`
}

// weekKeyが指す週の月曜日の日付を返す。
export function getWeekStartDate(weekKey: string): string {
  const [yearStr, weekStr] = weekKey.split('-W')
  const year = Number(yearStr)
  const week = Number(weekStr)
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const jan4DayNum = (jan4.getUTCDay() + 6) % 7
  const week1Monday = new Date(jan4.getTime() - jan4DayNum * 86400000)
  const target = new Date(week1Monday.getTime() + (week - 1) * 7 * 86400000)
  return `${target.getUTCFullYear()}-${pad2(target.getUTCMonth() + 1)}-${pad2(target.getUTCDate())}`
}

export function getWeekEndDate(weekKey: string): string {
  return addDays(getWeekStartDate(weekKey), 6)
}

export function addWeeks(weekKey: string, delta: number): string {
  return getWeekKey(addDays(getWeekStartDate(weekKey), delta * 7))
}

export function currentWeekKey(): string {
  return getWeekKey(todayStr())
}
