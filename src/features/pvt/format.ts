// Display-only rounding for the reaction test (stored values are never rounded).
export function formatMs(v: number | null): string {
  return v === null ? '‐' : `${Math.round(v)}`
}

export function formatScore(v: number | null): string {
  return v === null ? '‐' : v.toFixed(2)
}
