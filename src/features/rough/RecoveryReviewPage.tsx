import { useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from 'react'
import { ReviewOverlapError, saveRecoveryReview } from '@/db/recoveryReviews'
import type { RecoveryReviewRecord, SignTag } from '@/db/types'
import { useRoughPeriods, type RoughPeriodsState } from '@/hooks/useRoughPeriods'
import { newId } from '@/lib/id'
import {
  clearRecoveryDraft,
  draftKeyForChunk,
  draftKeyForEdit,
  loadRecoveryDraft,
  saveRecoveryDraft,
  type RecoveryDraft,
} from '@/lib/recoveryDraftStore'
import { answersFrom, EMPTY_FORM, formFrom, hasAnyAnswer, type RecoveryReviewForm } from '@/lib/recoveryReview'
import { roughDaySummary, SIGN_TAGS } from '@/lib/roughDay'
import { formatSpan, neighborReviews, spanDays, type DateSpan } from '@/lib/roughPeriods'
import { sameValue } from '@/lib/sameValue'
import { STORY_TIME_SLOTS } from '@/lib/storyEntry'
import { dayLabel } from './format'

export type ReviewTarget = { kind: 'new'; chunk: DateSpan } | { kind: 'edit'; id: string }

interface RecoveryReviewPageProps {
  target: ReviewTarget
  onBack: () => void
  /** After a save: back where it was opened from (spec: 「振り返りを保存しました」 there). */
  onSaved: () => void
}

/** 振り返りの入力画面 (spec 更新履歴 2026-12-29). */
export function RecoveryReviewPage(props: RecoveryReviewPageProps) {
  const state = useRoughPeriods()
  if (!state) return <p className="p-4 text-sm text-neutral-500">読み込み中...</p>
  return <ReviewEditor {...props} state={state} />
}

interface Session {
  key: string
  draft: RecoveryDraft
  /** What a save would compare against (the stored review, or empty). */
  original: RecoveryReviewForm
  restored: boolean
}

function startSession(key: string, id: string, period: DateSpan, original: RecoveryReviewForm): Session {
  const saved = loadRecoveryDraft(key)
  if (saved && saved.id === id) return { key, draft: saved, original, restored: true }
  return { key, draft: { id, period, form: original }, original, restored: false }
}

function sessionForEdit(review: RecoveryReviewRecord, widenTo?: DateSpan, key = draftKeyForEdit(review.id)): Session {
  const period = widenTo
    ? {
        start: widenTo.start < review.periodStart ? widenTo.start : review.periodStart,
        end: widenTo.end > review.periodEnd ? widenTo.end : review.periodEnd,
      }
    : { start: review.periodStart, end: review.periodEnd }
  return startSession(key, review.id, period, formFrom(review))
}

function ReviewEditor({ target, onBack, onSaved, state }: RecoveryReviewPageProps & { state: RoughPeriodsState }) {
  const { reviews, today, days } = state
  // Chosen once on open; the live data changing underneath doesn't re-run it.
  const [session, setSession] = useState<Session | null>(() => {
    if (target.kind === 'edit') {
      const r = reviews.find((x) => x.id === target.id)
      return r ? sessionForEdit(r) : null
    }
    const key = draftKeyForChunk(target.chunk)
    const saved = loadRecoveryDraft(key)
    if (saved) return { key, draft: saved, original: reviewFormFor(saved.id, reviews), restored: true }
    const { before, after } = neighborReviews(target.chunk, reviews)
    if (before || after) return null // ask first: 含める or 別の振り返り
    return startSession(key, newId('rr'), target.chunk, EMPTY_FORM)
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [showHint, setShowHint] = useState(false)

  if (target.kind === 'edit' && session === null) {
    return (
      <div className="space-y-4 p-4">
        <BackButton onBack={onBack} />
        <p className="text-sm text-neutral-500">この振り返りは見つかりませんでした（ほかの端末で消された可能性があります）。</p>
      </div>
    )
  }

  if (session === null && target.kind === 'new') {
    const { before, after } = neighborReviews(target.chunk, reviews)
    const key = draftKeyForChunk(target.chunk)
    const chunkText = formatSpan(target.chunk, today)
    return (
      <div className="space-y-4 p-4">
        <BackButton onBack={onBack} />
        <h1 className="text-lg font-medium">{chunkText} の振り返り</h1>
        <p className="text-sm text-neutral-500">
          {chunkText} は、すでに書いた振り返りのすぐ{before && after ? '前後' : before ? '後' : '前'}の日です。
        </p>
        <div className="space-y-2">
          {[before, after].map(
            (r) =>
              r && (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    const full = reviews.find((x) => x.id === r.id)
                    if (full) setSession(sessionForEdit(full, target.chunk, key))
                  }}
                  className="min-h-12 w-full rounded border border-neutral-300 px-3 py-2 text-left text-sm dark:border-neutral-700"
                >
                  {formatSpan({ start: r.periodStart, end: r.periodEnd }, today)} の振り返りに含める
                  <span className="block text-xs text-neutral-500">期間を広げて、その振り返りを書き足します</span>
                </button>
              ),
          )}
          <button
            type="button"
            onClick={() => setSession(startSession(key, newId('rr'), target.chunk, EMPTY_FORM))}
            className="min-h-12 w-full rounded border border-neutral-300 px-3 py-2 text-left text-sm dark:border-neutral-700"
          >
            別の振り返りとして書く
          </button>
        </div>
      </div>
    )
  }

  const s = session as Session
  const { form, period } = s.draft
  const canSave = hasAnyAnswer(answersFrom(form as unknown as Record<string, unknown>, period.end).answers)
  const dirty = !sameValue(form, s.original)
  const isExisting = reviews.some((r) => r.id === s.draft.id)

  function update(patch: Partial<RecoveryReviewForm>) {
    setShowHint(false)
    setSession((cur) => {
      if (!cur) return cur
      const draft = { ...cur.draft, form: { ...cur.draft.form, ...patch } }
      if (sameValue(draft.form, cur.original) && sameValue(draft.period, periodOf(cur.draft.id, reviews, draft.period))) {
        clearRecoveryDraft(cur.key)
      } else {
        saveRecoveryDraft(cur.key, draft)
      }
      return { ...cur, draft }
    })
  }

  function discardDraft() {
    clearRecoveryDraft(s.key)
    if (target.kind === 'new') {
      const { before, after } = neighborReviews(target.chunk, reviews)
      if (before || after) {
        setSession(null)
        return
      }
      setSession(startSession(s.key, newId('rr'), target.chunk, EMPTY_FORM))
      return
    }
    const r = reviews.find((x) => x.id === s.draft.id)
    if (r) setSession({ ...sessionForEdit(r), restored: false })
  }

  async function save() {
    if (!canSave) {
      setShowHint(true)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await saveRecoveryReview({ id: s.draft.id, period, form })
      clearRecoveryDraft(s.key)
      onSaved()
    } catch (e) {
      setError(
        e instanceof ReviewOverlapError
          ? 'ほかの振り返りと期間が重なるため保存できませんでした。'
          : '保存できませんでした。もう一度押してください。',
      )
    } finally {
      setSaving(false)
    }
  }

  const periodTags = new Set<SignTag>()
  for (const d of spanDays(period)) for (const t of days.get(d)?.roughDay?.tags ?? []) periodTags.add(t)

  const saveButton = (wide: boolean) => (
    <button
      type="button"
      onClick={() => void save()}
      aria-disabled={!canSave || saving}
      className={`min-h-11 rounded px-4 text-sm ${wide ? 'w-full' : ''} ${
        canSave ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900' : 'bg-neutral-200 text-neutral-500 dark:bg-neutral-800'
      }`}
    >
      保存
    </button>
  )

  return (
    <div className="space-y-6 p-4 pb-16">
      <div className="flex items-center justify-between">
        <BackButton onBack={onBack} />
        {saveButton(false)}
      </div>

      <h1 className="text-lg font-medium">{formatSpan(period, today)} の振り返り</h1>

      {s.restored && (
        <p className="flex items-center justify-between gap-2 rounded bg-neutral-100 px-3 py-2 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
          書きかけを戻しました
          <button type="button" onClick={discardDraft} className="min-h-11 underline underline-offset-4">
            下書きを消す
          </button>
        </p>
      )}
      {isExisting && dirty && !s.restored && <p className="text-xs text-neutral-500">未保存の変更があります</p>}

      <section className="space-y-1">
        <h2 className="text-sm font-medium text-neutral-500">この期間の記録</h2>
        <ul className="space-y-1 text-sm">
          {spanDays(period).map((d) => {
            const b = days.get(d)
            const line = b
              ? [b.roughDay ? roughDaySummary(b.roughDay, b.morningCondition) : '', b.highlight ? `「${clip(b.highlight, 20)}」` : '']
                  .filter(Boolean)
                  .join(' ')
              : 'ページなし'
            return (
              <li key={d} className="flex gap-2">
                <span className="shrink-0 text-neutral-500">{dayLabel(d)}</span>
                <span>{line || '記録あり'}</span>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">いつごろから調子が悪くなった？</h2>
        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="始まりの日付"
            value={form.onsetDate}
            max={period.end}
            onChange={(e) => update({ onsetDate: e.target.value > period.end ? '' : e.target.value })}
            className="min-h-11 flex-1 rounded border border-neutral-300 px-3 text-base dark:border-neutral-700 dark:bg-neutral-900"
          />
          {form.onsetDate !== '' && (
            <button type="button" onClick={() => update({ onsetDate: '' })} className="min-h-11 px-2 text-sm text-neutral-500 underline underline-offset-4">
              日付を消す
            </button>
          )}
        </div>
        {form.onsetDate === '' && <p className="text-xs text-neutral-400">空のままなら「わからない」として保存します</p>}
        <div role="group" aria-label="始まりの時間帯" className="grid grid-cols-3 gap-2">
          {STORY_TIME_SLOTS.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={form.onsetTimeSlot === t.value}
              onClick={() => update({ onsetTimeSlot: form.onsetTimeSlot === t.value ? null : t.value })}
              className={chip(form.onsetTimeSlot === t.value)}
            >
              {t.label}
              {t.range && <span className="block text-[10px] opacity-70">{t.range}</span>}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">最初に出たサインは？（体・気分・行動）</h2>
        {periodTags.size > 0 && <p className="text-xs text-neutral-400">点線は、この期間に記録した状態です</p>}
        <div role="group" aria-label="サイン" className="flex flex-wrap gap-2">
          {SIGN_TAGS.map((t) => {
            const on = form.signTags.includes(t.value)
            return (
              <button
                key={t.value}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  update({
                    signTags: on
                      ? form.signTags.filter((x) => x !== t.value)
                      : SIGN_TAGS.map((x) => x.value).filter((v) => v === t.value || form.signTags.includes(v)),
                  })
                }
                className={`${chip(on, !on && periodTags.has(t.value))} px-3`}
              >
                {t.label}
              </button>
            )
          })}
        </div>
        <AutoGrowTextarea aria-label="サイン（自由記述）" value={form.signs} onChange={(e) => update({ signs: e.target.value })} />
      </section>

      <TextQuestion title="休んでいる間、何をしていた？" value={form.restActivities} onChange={(v) => update({ restActivities: v })} />
      <TextQuestion title="何をきっかけに戻ってきた？" value={form.recoveryTriggers} onChange={(v) => update({ recoveryTriggers: v })} />
      <TextQuestion
        title="次に同じ状態になったら、最初に何をする？"
        value={form.nextTime}
        onChange={(v) => update({ nextTime: v.replace(/\n/g, ' ') })}
        oneLine
      />
      <TextQuestion
        title="スマホやほかの記録から分かったこと"
        note="スクリーンタイム・歩数・写真・メッセージの時刻など"
        value={form.externalClues}
        onChange={(v) => update({ externalClues: v })}
      />

      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="space-y-1">
        {saveButton(true)}
        <p aria-live="polite" className={`text-center text-xs ${showHint ? 'text-neutral-700 dark:text-neutral-200' : 'text-neutral-400'}`}>
          {canSave ? '' : '1つ書くと保存できます'}
        </p>
      </div>
    </div>
  )
}

function reviewFormFor(id: string, reviews: readonly RecoveryReviewRecord[]): RecoveryReviewForm {
  const r = reviews.find((x) => x.id === id)
  return r ? formFrom(r) : EMPTY_FORM
}

function periodOf(id: string, reviews: readonly RecoveryReviewRecord[], fallback: DateSpan): DateSpan {
  const r = reviews.find((x) => x.id === id)
  return r ? { start: r.periodStart, end: r.periodEnd } : fallback
}

function clip(text: string, n: number): string {
  const chars = [...text]
  return chars.length > n ? `${chars.slice(0, n).join('')}…` : text
}

function chip(selected: boolean, hinted = false): string {
  return `min-h-11 rounded border px-2 text-sm ${
    selected
      ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
      : hinted
        ? 'border-dashed border-neutral-500 dark:border-neutral-400'
        : 'border-neutral-300 dark:border-neutral-700'
  }`
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className="-mx-2 min-h-11 px-2 text-sm text-neutral-500">
      ← 戻る
    </button>
  )
}

interface TextQuestionProps {
  title: string
  note?: string
  value: string
  onChange: (v: string) => void
  oneLine?: boolean
}

function TextQuestion({ title, note, value, onChange, oneLine }: TextQuestionProps) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{title}</h2>
      {note && <p className="text-xs text-neutral-400">（{note}）</p>}
      <AutoGrowTextarea aria-label={title} value={value} rows={oneLine ? 1 : 3} onChange={(e) => onChange(e.target.value)} />
    </section>
  )
}

// Grows with its content so long answers don't scroll inside a box (16px: no iOS zoom).
function AutoGrowTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [props.value])
  const { className, ...rest } = props
  return (
    <textarea
      ref={ref}
      rows={3}
      {...rest}
      className={`w-full resize-none overflow-hidden rounded border border-neutral-300 px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900 ${className ?? ''}`}
    />
  )
}
