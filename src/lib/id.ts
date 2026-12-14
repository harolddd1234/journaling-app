// Random string ids for app-generated keys (story entries, reading notes).
// randomUUID needs a secure context; a LAN dev URL on a phone isn't one, so
// fall back to time + random there.
export function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID()
    } catch {
      // fall through
    }
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
