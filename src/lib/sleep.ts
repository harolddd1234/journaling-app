export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function sleepDurationMinutes(bedMinutes: number, wakeMinutes: number): number {
  return wakeMinutes <= bedMinutes ? wakeMinutes + 1440 - bedMinutes : wakeMinutes - bedMinutes
}

export function formatHours(minutes: number): string {
  return `${(minutes / 60).toFixed(1)}h`
}

// e.g. +0.5 / −1.2 / ±0.0, for the duration-vs-threshold delta label.
export function formatHoursDelta(minutes: number): string {
  if (minutes === 0) return '±0.0'
  const sign = minutes > 0 ? '+' : '−'
  return `${sign}${Math.abs(minutes / 60).toFixed(1)}`
}
