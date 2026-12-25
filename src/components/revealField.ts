// Used when a daily-page section is opened by a tap (spec 更新履歴 2026-12-25).

/**
 * Brings `target` (or, when everything is entered, the content's top) into
 * view if it is off screen, and outlines the target until it is touched.
 * Never focuses: a field focus would open the iPhone keyboard.
 */
export function revealField(content: HTMLElement, fieldId: string | undefined) {
  const target = fieldId ? content.querySelector<HTMLElement>(`[data-field="${CSS.escape(fieldId)}"]`) : null
  const el = target ?? content
  const r = el.getBoundingClientRect()
  // 96px: the stuck header (and the status bar) cover the top of the screen.
  if (r.top < 96 || r.top > window.innerHeight - 48) {
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: target ? 'center' : 'start', behavior: smooth ? 'smooth' : 'auto' })
  }
  if (target) markAttention(target)
}

function markAttention(el: HTMLElement) {
  el.classList.add('field-attention')
  const clear = () => {
    el.classList.remove('field-attention')
    el.removeEventListener('pointerdown', clear)
    el.removeEventListener('focusin', clear)
    el.removeEventListener('input', clear)
  }
  el.addEventListener('pointerdown', clear)
  el.addEventListener('focusin', clear)
  el.addEventListener('input', clear)
}
