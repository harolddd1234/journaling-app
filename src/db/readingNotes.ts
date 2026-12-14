import { db } from './schema'
import type { ReadingNoteRecord } from './types'
import { normalizeProgress, optionalText } from '@/lib/readingNotes'

// 読書メモ (spec ◎読書メモ, 更新履歴 2026-12-14). Saves follow the cloud-sync
// rule (段階③): write only what changed. The first save creates the row
// whole (add); later saves update the fields that differ from what the
// screen last knew was stored (its base). upsert is never used: a debounced
// save landing right after a delete would bring back a row without a title.

/** What the input screen edits. */
export interface ReadingNoteContent {
  title: string
  author?: string
  genre?: string
  progress: number
  finishedDate?: string
  summary?: string
  highlights?: string
  note?: string
}

const TEXT_KEYS = ['author', 'genre', 'summary', 'highlights', 'note'] as const

/** The stored form of the screen's input: trimmed title/author/genre, empty -> absent. */
export function normalizeContent(c: ReadingNoteContent): ReadingNoteContent {
  const out: ReadingNoteContent = { title: c.title.trim(), progress: normalizeProgress(c.progress) }
  out.author = optionalText(c.author)
  out.genre = optionalText(c.genre)
  // Long texts keep their own spacing; only all-blank counts as empty.
  for (const k of ['summary', 'highlights', 'note'] as const) {
    const v = c[k]
    out[k] = v === undefined || v.trim() === '' ? undefined : v
  }
  out.finishedDate = out.progress >= 100 ? c.finishedDate : undefined
  return out
}

export function contentOf(r: ReadingNoteRecord): ReadingNoteContent {
  return normalizeContent({
    title: r.title,
    author: r.author,
    genre: r.genre,
    progress: r.progress,
    finishedDate: r.finishedDate,
    summary: r.summary,
    highlights: r.highlights,
    note: r.note,
  })
}

/**
 * Fields of `next` that differ from `base`. progress and finishedDate always
 * travel together: field-level sync merges per field, so writing one without
 * the other could pair one device's progress with another's date.
 */
export function changedFields(base: ReadingNoteContent, next: ReadingNoteContent): Partial<ReadingNoteContent> {
  const out: Partial<ReadingNoteContent> = {}
  if (base.title !== next.title) out.title = next.title
  for (const k of TEXT_KEYS) if (base[k] !== next[k]) out[k] = next[k]
  if (base.progress !== next.progress || base.finishedDate !== next.finishedDate) {
    out.progress = next.progress
    out.finishedDate = next.finishedDate
  }
  return out
}

export type SaveResult = 'created' | 'updated' | 'unchanged' | 'deleted'

/**
 * One save of the input screen, in one transaction.
 * - `created: false` (never written yet): add the whole row.
 * - `created: true` and the row is gone (deleted here or on another device):
 *   write nothing and report 'deleted'.
 * - otherwise: update only the fields that differ from `base`.
 * An empty title is never written (the caller doesn't save then either).
 */
export async function saveReadingNote(
  id: string,
  content: ReadingNoteContent,
  base: ReadingNoteContent | null,
  created: boolean,
  now: string = new Date().toISOString(),
): Promise<SaveResult> {
  const next = normalizeContent(content)
  if (next.title === '') return 'unchanged'
  return db.transaction('rw', db.readingNotes, async () => {
    const exists = (await db.readingNotes.where('id').equals(id).count()) > 0
    if (!exists) {
      if (created) return 'deleted'
      const row: ReadingNoteRecord = { id, ...next, createdAt: now, updatedAt: now }
      for (const k of Object.keys(row) as (keyof ReadingNoteRecord)[]) if (row[k] === undefined) delete row[k]
      await db.readingNotes.add(row)
      return 'created'
    }
    const changes = base === null ? next : changedFields(base, next)
    if (Object.keys(changes).length === 0) return 'unchanged'
    await db.readingNotes.update(id, { ...changes, updatedAt: now })
    return 'updated'
  })
}

export async function deleteReadingNote(id: string): Promise<void> {
  await db.readingNotes.delete(id)
}

export function getReadingNotes(): Promise<ReadingNoteRecord[]> {
  return db.readingNotes.toArray()
}

export function getReadingNote(id: string): Promise<ReadingNoteRecord | undefined> {
  return db.readingNotes.get(id)
}
