import type { RecordMark as Mark } from '@/lib/recordMarks'

// 月次ページの記録の印 (spec 更新履歴 2026-12-29). Shape tells them apart as
// well as color: filled circle / half circle / amber with 「…」 / amber ring
// with ✓ / dotted ring. 'loading' is a plain ring of the same size, so the
// layout doesn't move and nothing reads as 「記録なし」 before the data is in.
// 2px borders: a 1px dotted line on a 16px circle looks solid on iOS (UI/UX review).
export function RecordMark({ kind }: { kind: Mark | 'loading' }) {
  const base = 'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full'
  switch (kind) {
    case 'filled':
      return <span aria-hidden="true" className={`${base} bg-emerald-500 dark:bg-emerald-400`} />
    case 'highlightOnly':
      return (
        <span
          aria-hidden="true"
          className={`${base} border-2 border-current text-lime-500 dark:text-lime-400`}
          style={{ backgroundImage: 'linear-gradient(90deg, currentColor 50%, transparent 50%)' }}
        />
      )
    case 'rough':
      return (
        <span
          aria-hidden="true"
          className={`${base} bg-amber-300 text-[10px] font-bold leading-none text-amber-900 dark:bg-amber-400 dark:text-neutral-900`}
        >
          …
        </span>
      )
    case 'reviewed':
      return (
        <span
          aria-hidden="true"
          className={`${base} border-2 border-amber-400 text-[9px] font-bold leading-none text-amber-600 dark:text-amber-300`}
        >
          ✓
        </span>
      )
    case 'none':
      return <span aria-hidden="true" className={`${base} border-2 border-dotted border-neutral-400 dark:border-neutral-600`} />
    case 'loading':
      return <span aria-hidden="true" className={`${base} border-2 border-neutral-200 dark:border-neutral-800`} />
    case 'future':
      return <span aria-hidden="true" className={base} />
  }
}
