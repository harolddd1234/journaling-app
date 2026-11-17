import { useEffect, useRef, type ReactNode } from 'react'

interface BottomSheetProps {
  open: boolean
  onClose: () => void
  children: ReactNode
  ariaLabel: string
}

// Same native <dialog> pattern as ExportReminderModal / DailyMessageModal,
// pinned to the bottom of the screen. onClose is wired to the dialog's native
// close event so Escape / backdrop-less dismissals keep the caller's state in
// sync (otherwise the sheet could not be reopened).
export function BottomSheet({ open, onClose, children, ariaLabel }: BottomSheetProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-label={ariaLabel}
      onClose={onClose}
      // Tailwind's preflight removes the dialog's default margins; anchor it
      // to the bottom edge instead of the centre.
      style={{ margin: 'auto auto 0 auto', paddingBottom: 'env(safe-area-inset-bottom)' }}
      className="max-h-[85svh] w-full max-w-md overflow-y-auto rounded-t-xl bg-white text-neutral-900 backdrop:bg-black/50 dark:bg-neutral-900 dark:text-neutral-100"
    >
      {open && children}
    </dialog>
  )
}
