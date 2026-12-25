import { useLayoutEffect, useRef, type ReactNode } from 'react'

// 日次ページの折りたたみ (spec 更新履歴 2026-12-25). Both parts are controlled
// (open / onToggle only): the story diary's every way of closing must go
// through DailyPage's leave rule for an open form.

interface CollapsibleSectionProps {
  /** The name alone: also used in the end button ([▴ 名前を閉じる]). */
  title: string
  /** Muted text right after the name, such as （任意）. */
  note?: string
  /** Shown on the header row, open or closed (null: nothing). */
  summary: string | null
  open: boolean
  onToggle: () => void
  /** CSS `top` of the header while open (below the status bar / the remote banner). */
  stickyTop: string
  /** Opened by the user's tap (not by a restore): the content just mounted. */
  onUserOpen?: (content: HTMLElement) => void
  children: ReactNode
}

export function CollapsibleSection({
  title,
  note,
  summary,
  open,
  onToggle,
  stickyTop,
  onUserOpen,
  children,
}: CollapsibleSectionProps) {
  const headerRef = useRef<HTMLButtonElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  // What the last tap here asked for, handled once the DOM has changed.
  const requestRef = useRef<'open' | 'close' | 'closeFromEnd' | null>(null)

  function toggle(from: 'header' | 'end') {
    requestRef.current = open ? (from === 'end' ? 'closeFromEnd' : 'close') : 'open'
    onToggle()
  }

  useLayoutEffect(() => {
    const request = requestRef.current
    requestRef.current = null
    if (request === null) return
    if (request === 'open') {
      if (open && contentRef.current) onUserOpen?.(contentRef.current)
      return
    }
    if (open) return
    // The content is gone: bring the header back into view if it went off
    // screen, and keep keyboard focus on the page after the end button.
    const header = headerRef.current
    if (!header) return
    const r = header.getBoundingClientRect()
    if (r.top < 0 || r.bottom > window.innerHeight) header.scrollIntoView({ block: 'start' })
    if (request === 'closeFromEnd') header.focus({ preventScroll: true })
    // Runs only after this component's own taps (requestRef).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <section>
      <button
        ref={headerRef}
        type="button"
        aria-expanded={open}
        onClick={() => toggle('header')}
        style={open ? { top: stickyTop } : undefined}
        className={`-mx-4 flex min-h-11 w-[calc(100%+2rem)] items-center gap-2 px-4 py-2 text-left ${
          open ? 'section-header-stuck sticky z-30 bg-white dark:bg-neutral-950' : ''
        }`}
      >
        <span aria-hidden="true" className="w-3 shrink-0 text-neutral-500">
          {open ? '▾' : '▸'}
        </span>
        <span className="shrink-0 text-sm font-medium text-neutral-700 dark:text-neutral-200">{title}</span>
        {note && <span className="-ml-1.5 shrink-0 text-xs text-neutral-500">{note}</span>}
        <span className="min-w-0 flex-1 truncate text-xs text-neutral-500">{summary}</span>
        <span className="shrink-0 text-xs text-violet-700 underline underline-offset-2 dark:text-violet-300">
          {open ? '閉じる' : '開く'}
        </span>
      </button>
      {open && (
        <div
          ref={contentRef}
          className="rounded-lg border border-l-4 border-violet-200 border-l-violet-400 bg-violet-50/60 p-3 dark:border-violet-900 dark:border-l-violet-600 dark:bg-violet-950/30"
        >
          {children}
          <button
            type="button"
            onClick={() => toggle('end')}
            className="mt-4 flex min-h-11 w-full items-center justify-center rounded border border-violet-200 text-sm text-violet-800 dark:border-violet-800 dark:text-violet-200"
          >
            ▴ {title}を閉じる
          </button>
        </div>
      )}
    </section>
  )
}

interface DisclosureProps {
  title: string
  summary?: string | null
  open: boolean
  onToggle: () => void
  children: ReactNode
}

/** A fold inside a section: same marks as CollapsibleSection, no sticky header or end button. */
export function Disclosure({ title, summary, open, onToggle, children }: DisclosureProps) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-11 w-full items-center gap-2 text-left"
      >
        <span aria-hidden="true" className="w-3 shrink-0 text-neutral-500">
          {open ? '▾' : '▸'}
        </span>
        <span className="shrink-0 text-sm font-medium text-neutral-500">{title}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-neutral-500">{summary}</span>
        <span className="shrink-0 text-xs text-violet-700 underline underline-offset-2 dark:text-violet-300">
          {open ? '閉じる' : '開く'}
        </span>
      </button>
      {open && (
        <div className="mt-1 space-y-3 border-l-2 border-neutral-300 pl-3 dark:border-neutral-700">{children}</div>
      )}
    </div>
  )
}

