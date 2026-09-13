import { useEffect, useRef, useState } from 'react'
import { downloadDataExport } from '@/db/export'
import { markWeeklyExportPromptShown } from '@/db/appSettings'

interface ExportReminderModalProps {
  open: boolean
}

// open is derived from appSettings.lastExportPromptWeekKey by the caller, so
// this component doesn't need an onClose callback: every way of dismissing
// it (Escape, the close button, or finishing an export) writes
// lastExportPromptWeekKey via markWeeklyExportPromptShown, and the live
// query re-render is what actually closes it. All three paths funnel
// through the dialog's native onClose so the write happens exactly once per
// dismissal, however it was triggered.
export function ExportReminderModal({ open }: ExportReminderModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    if (open) {
      dialogRef.current?.showModal()
    } else {
      dialogRef.current?.close()
    }
  }, [open])

  async function handleExport() {
    setExporting(true)
    try {
      await downloadDataExport()
    } finally {
      setExporting(false)
    }
    dialogRef.current?.close()
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={() => void markWeeklyExportPromptShown()}
      // Tailwindのプリフライト(*{margin:0})がブラウザ既定のdialog:modalの
      // margin:auto中央寄せを打ち消すため、明示的に上寄せ+左右中央寄せの余白を
      // 指定する(margin-bottomのautoが無いとinset:0のfixed配置内で余白が0の
      // ままになり左上に張り付く)。上端はノッチ・ステータスバーのある端末でも
      // 干渉しないよう、セーフエリアと1remの大きい方を確保する。
      style={{ margin: 'max(1rem, env(safe-area-inset-top)) auto auto auto' }}
      className="rounded-lg p-4 backdrop:bg-black/50 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <div className="w-72 space-y-3">
        <h2 className="text-sm font-medium">今週分をエクスポートしませんか？</h2>
        <p className="text-xs text-neutral-500">記録データをJSONファイルとしてダウンロードします。</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => dialogRef.current?.close()} className="text-sm underline">
            閉じる
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="rounded bg-neutral-900 px-3 py-1 text-sm text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
          >
            {exporting ? '書き出し中...' : 'エクスポートする'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
