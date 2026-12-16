import { useEffect, useRef, useState } from 'react'
import { dismissPvtPrompt } from '@/db/appSettings'
import type { PvtSlot } from '@/db/types'
import { pvtSlotLabel } from '@/lib/pvt'

// 反応テストの促し (2026-12-16, spec ◎反応時間テスト). Every way of closing,
// 受ける included, marks the 回 as closed for today, so it never comes back
// the same day; the live settings query then hides it.

type Action = 'take' | 'skip' | 'allDay' | 'external'

interface PvtPromptModalProps {
  /** null = nothing to show. */
  slot: PvtSlot | null
  /** The test's count (設定の回数). */
  count: number
  onTake: () => void
}

/** Monthly page: a dialog (the same native <dialog> pattern as ExportReminderModal). */
export function PvtPromptModal({ slot, count, onTake }: PvtPromptModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const actionRef = useRef<Action>('skip')
  const shownSlotRef = useRef<PvtSlot | null>(null)
  const [label, setLabel] = useState('')

  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (slot !== null) {
      shownSlotRef.current = slot
      actionRef.current = 'skip' // Escape = 今回はしない
      setLabel(pvtSlotLabel(slot))
      if (!d.open) d.showModal()
    } else if (d.open) {
      // Hidden from outside (the 回 ended, a dismissal elsewhere): no write.
      actionRef.current = 'external'
      d.close()
    }
  }, [slot])

  function close(action: Action) {
    actionRef.current = action
    dialogRef.current?.close()
  }

  function handleClose() {
    const action = actionRef.current
    const shown = shownSlotRef.current
    if (action === 'external' || shown === null) return
    void dismissPvtPrompt(shown, action === 'allDay')
    if (action === 'take') onTake()
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={handleClose}
      style={{ margin: 'max(1rem, env(safe-area-inset-top)) auto auto auto' }}
      className="rounded-lg p-4 backdrop:bg-black/50 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <div className="w-72 space-y-4">
        <p className="text-base font-medium">{label}の反応テスト（{count}回）</p>
        <p className="text-sm text-neutral-500">数字が出たらすぐタップするテストです。今は無理ならそのままで大丈夫です。</p>
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => close('take')}
            className="w-full rounded bg-neutral-900 py-2 text-sm text-white dark:bg-white dark:text-neutral-900"
          >
            受ける
          </button>
          <button
            type="button"
            onClick={() => close('skip')}
            className="w-full rounded border border-neutral-300 py-2 text-sm dark:border-neutral-700"
          >
            今回はしない
          </button>
          <button type="button" onClick={() => close('allDay')} className="w-full py-2 text-sm text-neutral-500 underline">
            今日はもう出さない
          </button>
        </div>
      </div>
    </dialog>
  )
}

function isTextFieldActive(): boolean {
  const el = document.activeElement as HTMLElement | null
  if (!el) return false
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
  if (el.tagName !== 'INPUT') return false
  const type = (el as HTMLInputElement).type
  return !['checkbox', 'radio', 'button', 'submit'].includes(type)
}

/**
 * Daily page (today): a strip at the top that doesn't cover the input. It
 * never appears while a text field has focus (the page would shift under the
 * typing); it waits until focus leaves the field.
 */
export function PvtPromptBanner({ slot, count, onTake }: PvtPromptModalProps) {
  const [shown, setShown] = useState<PvtSlot | null>(null)

  useEffect(() => {
    if (slot === null) {
      setShown(null)
      return
    }
    if (shown === slot) return
    let t = 0
    const tryShow = () => {
      if (!isTextFieldActive()) setShown(slot)
    }
    // Focus moves after focusout; check once it has settled.
    const onFocusOut = () => {
      window.clearTimeout(t)
      t = window.setTimeout(tryShow, 300)
    }
    tryShow()
    document.addEventListener('focusout', onFocusOut)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('focusout', onFocusOut)
    }
  }, [slot, shown])

  if (shown === null || slot === null) return null

  return (
    <div className="flex w-full items-center justify-between gap-3 bg-sky-50 px-4 py-2 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-100">
      <span>{pvtSlotLabel(shown)}の反応テスト（{count}回）</span>
      <span className="flex shrink-0 items-center gap-3">
        <button
          type="button"
          onClick={() => {
            void dismissPvtPrompt(shown, false)
            onTake()
          }}
          className="underline"
        >
          受ける
        </button>
        <button
          type="button"
          aria-label="今回はしない"
          onClick={() => void dismissPvtPrompt(shown, false)}
          className="-m-2 p-2 text-sky-700 dark:text-sky-300"
        >
          ×
        </button>
      </span>
    </div>
  )
}
