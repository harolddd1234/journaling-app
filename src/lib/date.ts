function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function todayStr(): string {
  return toDateStr(new Date())
}

export function toMonthId(dateStr: string): string {
  return dateStr.slice(0, 7)
}

export function currentMonthId(): string {
  return toMonthId(todayStr())
}

export function daysInMonth(monthId: string): string[] {
  const [year, month] = monthId.split('-').map(Number)
  const lastDay = new Date(year, month, 0).getDate()
  return Array.from({ length: lastDay }, (_, i) => `${monthId}-${pad2(i + 1)}`)
}

export function addMonths(monthId: string, delta: number): string {
  const [year, month] = monthId.split('-').map(Number)
  const d = new Date(year, month - 1 + delta, 1)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`
}

export function addDays(dateStr: string, delta: number): string {
  const [year, month, day] = dateStr.split('-').map(Number)
  const d = new Date(year, month - 1, day + delta)
  return toDateStr(d)
}

export function calendarDayDiff(fromDateStr: string, toDateStrValue: string): number {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number)
  const [ty, tm, td] = toDateStrValue.split('-').map(Number)
  const from = Date.UTC(fy, fm - 1, fd)
  const to = Date.UTC(ty, tm - 1, td)
  return Math.round((to - from) / (1000 * 60 * 60 * 24))
}
