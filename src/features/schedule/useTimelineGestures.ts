import { useEffect, useRef, useState, type RefObject } from 'react'
import { gestureReducer, LONG_PRESS_MS, type GestureEffect, type GestureState } from '@/lib/schedule'

export interface TimelineGestureHandlers {
  /** Tap (or long press) on empty space; y is px from the column top. */
  onTapEmpty: (y: number) => void
  onTapItem: (itemId: string) => void
  /** Drag finished; dy is the vertical offset in px. */
  onDrop: (itemId: string, dy: number) => void
}

export interface DragVisual {
  itemId: string
  dy: number
}

/**
 * Tap / long-press-drag handling for one timeline column, without a gesture
 * library (spec 2026-11-17).
 *
 * Touch: listeners are attached natively because React registers touchmove
 * as passive, and preventDefault is needed to stop the page scrolling while
 * an item is being dragged. Pointer Events are deliberately not used for
 * touch: with touch-action allowing pan-y the browser sends pointercancel as
 * soon as it starts scrolling, which would kill the drag.
 * Mouse: a separate Pointer Events path (desktop testing).
 *
 * The decision logic itself lives in the pure gestureReducer (unit-tested).
 */
export function useTimelineGestures(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  canDrag: boolean,
  handlers: TimelineGestureHandlers,
): DragVisual | null {
  const [drag, setDrag] = useState<DragVisual | null>(null)
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers
  const canDragRef = useRef(canDrag)
  canDragRef.current = canDrag

  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return

    let state: GestureState = { kind: 'idle' }
    let timer: ReturnType<typeof setTimeout> | null = null
    let startY = 0 // px from column top at press time

    const clearTimer = () => {
      if (timer !== null) clearTimeout(timer)
      timer = null
    }

    const apply = (effect: GestureEffect) => {
      switch (effect.type) {
        case 'tap':
          if (effect.itemId === null) handlersRef.current.onTapEmpty(startY)
          else handlersRef.current.onTapItem(effect.itemId)
          break
        case 'dragStart':
          setDrag({ itemId: effect.itemId, dy: 0 })
          break
        case 'dragMove':
          setDrag({ itemId: effect.itemId, dy: effect.dy })
          break
        case 'drop':
          setDrag(null)
          handlersRef.current.onDrop(effect.itemId, effect.dy)
          break
        case 'abort':
          setDrag(null)
          break
      }
    }

    const step = (event: Parameters<typeof gestureReducer>[1]): GestureEffect => {
      const [next, effect] = gestureReducer(state, event, canDragRef.current)
      state = next
      apply(effect)
      return effect
    }

    const down = (target: EventTarget | null, x: number, y: number) => {
      const itemEl = (target as Element | null)?.closest?.('[data-item-id]')
      startY = y - el.getBoundingClientRect().top
      step({ type: 'down', x, y, itemId: itemEl?.getAttribute('data-item-id') ?? null })
      clearTimer()
      timer = setTimeout(() => {
        timer = null
        step({ type: 'timer' })
      }, LONG_PRESS_MS)
    }

    // --- touch ---
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        clearTimer()
        step({ type: 'cancel' })
        return
      }
      const t = e.touches[0]
      down(e.target, t.clientX, t.clientY)
    }
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!t) return
      step({ type: 'move', x: t.clientX, y: t.clientY })
      if (state.kind === 'idle') clearTimer()
      if (state.kind === 'dragging') e.preventDefault()
    }
    const onTouchEnd = (e: TouchEvent) => {
      clearTimer()
      const effect = step({ type: 'up' })
      // We handled it ourselves: swallow the synthetic click / mouse events so
      // a sheet doesn't open twice or under the finger after a drag.
      if (effect.type !== 'none') e.preventDefault()
    }
    const onTouchCancel = () => {
      clearTimer()
      step({ type: 'cancel' })
    }
    const onContextMenu = (e: Event) => e.preventDefault()

    // --- mouse ---
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      down(e.target, e.clientX, e.clientY)
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
    }
    const onPointerMove = (e: PointerEvent) => {
      step({ type: 'move', x: e.clientX, y: e.clientY })
      if (state.kind === 'idle') clearTimer()
    }
    const onPointerUp = () => {
      clearTimer()
      step({ type: 'up' })
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd, { passive: false })
    el.addEventListener('touchcancel', onTouchCancel)
    el.addEventListener('contextmenu', onContextMenu)
    el.addEventListener('pointerdown', onPointerDown)
    return () => {
      clearTimer()
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchCancel)
      el.removeEventListener('contextmenu', onContextMenu)
      el.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      setDrag(null)
    }
  }, [ref, enabled])

  return drag
}
