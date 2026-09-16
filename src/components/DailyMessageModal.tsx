import { useEffect, useRef } from 'react'
import type { DailyMessage } from '@/lib/dailyMessages'

interface DailyMessageModalProps {
  message: DailyMessage | undefined
  open: boolean
  onClose: () => void
}

// ExportReminderModal.tsx と同じネイティブ<dialog>パターン。あちらは
// appSettingsから都度openを導出する設計だが、こちらはDBに保存しない一時的な
// UI状態のため、呼び出し側(MonthlyPage)のローカルstateをそのままopenに渡す。
// Escape/背景クリック/「閉じる」ボタンのいずれで閉じても、ネイティブdialogの
// onCloseイベント1箇所に集約してonClose()を呼ぶことで、呼び出し側のstateと
// dialogの表示状態が常に同期するようにする(ExportReminderModalと同じ設計)。
export function DailyMessageModal({ message, open, onClose }: DailyMessageModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (open) {
      dialogRef.current?.showModal()
    } else {
      dialogRef.current?.close()
    }
  }, [open])

  if (!message) return null

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="rounded-lg p-4 backdrop:bg-black/50 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <div className="w-72 space-y-3">
        <p className="text-sm italic text-neutral-700 dark:text-neutral-300">「{message.text}」</p>
        <h2 className="text-sm font-medium">{message.author}</h2>
        <p className="max-h-64 overflow-y-auto text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          {message.description}
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={() => dialogRef.current?.close()} className="text-sm underline">
            閉じる
          </button>
        </div>
      </div>
    </dialog>
  )
}
