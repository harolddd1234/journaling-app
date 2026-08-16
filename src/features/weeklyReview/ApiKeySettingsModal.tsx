import { useEffect, useRef, useState } from 'react'
import { clearApiKey, getApiKey, saveApiKey } from '@/db/apiKeySettings'

interface ApiKeySettingsModalProps {
  open: boolean
  onClose: () => void
}

// 本アプリ初のモーダルUI。既存コードベースにダイアログ/オーバーレイの前例が
// ないため、フォーカストラップ・Escapeキー閉じを標準搭載するネイティブ
// <dialog>要素を採用する。
export function ApiKeySettingsModal({ open, onClose }: ApiKeySettingsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState('')
  const [hasExisting, setHasExisting] = useState(false)

  useEffect(() => {
    if (open) {
      setValue('')
      void getApiKey().then((key) => setHasExisting(key !== null))
      dialogRef.current?.showModal()
    } else {
      dialogRef.current?.close()
    }
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="rounded-lg p-4 backdrop:bg-black/50 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <div className="w-72 space-y-3">
        <h2 className="text-sm font-medium">Anthropic APIキー設定</h2>
        <input
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={hasExisting ? '設定済み（変更する場合のみ入力）' : 'sk-ant-...'}
          className="w-full rounded border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
        />
        <p className="text-xs text-neutral-500">
          このAPIキーで発生したAnthropicの利用料はご自身のアカウントに請求されます。
        </p>
        <div className="flex items-center justify-between gap-2">
          {hasExisting ? (
            <button
              type="button"
              onClick={() => void clearApiKey().then(onClose)}
              className="text-xs text-red-600 underline dark:text-red-400"
            >
              キーを削除
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="text-sm underline">
              キャンセル
            </button>
            <button
              type="button"
              disabled={!value.trim()}
              onClick={() =>
                void saveApiKey(value.trim()).then(() => {
                  setValue('')
                  onClose()
                })
              }
              className="rounded bg-neutral-900 px-3 py-1 text-sm text-white disabled:opacity-40 dark:bg-white dark:text-neutral-900"
            >
              保存
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
