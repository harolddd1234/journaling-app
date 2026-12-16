import type { PvtInputType } from '@/db/types'

// Browser-side bits of the reaction test (2026-12-16): device facts, the
// timeout cue, the screen wake lock. Kept apart from lib/pvt (pure).

export function isCoarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false
}

export function pointerInput(pointerType: string): PvtInputType {
  return pointerType === 'mouse' ? 'mouse' : 'touch'
}

export function platformName(): string {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  return nav.userAgentData?.platform || navigator.platform || ''
}

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'

/** Created inside the 開始 tap, so iOS lets it play later. */
export function createCue(): AudioContext | null {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return null
    const ctx = new Ctx()
    void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

export function playCue(ctx: AudioContext | null): void {
  if (!ctx) return
  try {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 880
    gain.gain.value = 0.2
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.3)
  } catch {
    // no sound: the flash still shows
  }
}

type WakeLockLike = { release: () => Promise<void> }

export async function requestWakeLock(): Promise<WakeLockLike | null> {
  try {
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockLike> } }).wakeLock
    return wl ? await wl.request('screen') : null
  } catch {
    return null
  }
}
