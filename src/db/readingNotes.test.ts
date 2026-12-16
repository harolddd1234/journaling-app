import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { changedFields, deleteReadingNote, normalizeContent, saveReadingNote, type ReadingNoteContent } from './readingNotes'
import { summarizeLocalRecords, clearSyncedTables } from './localRecords'
import { buildExportEnvelope, serializeExportEnvelope } from './export'
import { stripSyncFields } from './syncFields'

// The cloud addon tags rows with owner/realmId; compare the app fields only.
const row = async (id: string) => {
  const r = await db.readingNotes.get(id)
  return r && stripSyncFields(r)
}
import { fullSelection, parseImportText } from '@/features/importData/importData'
import { applyImport } from '@/features/importData/applyImport'

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
})

const content = (over: Partial<ReadingNoteContent> = {}): ReadingNoteContent => ({
  title: '本',
  progress: 10,
  ...over,
})

describe('saveReadingNote', () => {
  it('adds once, then updates only the changed fields', async () => {
    expect(await saveReadingNote('n1', content({ author: ' 著者 ' }), null, false, 't1')).toBe('created')
    expect(await row('n1')).toEqual({
      id: 'n1',
      title: '本',
      author: '著者',
      progress: 10,
      createdAt: 't1',
      updatedAt: 't1',
    })
    const base = normalizeContent(content({ author: '著者' }))
    // Another device changed the genre meanwhile; this save must not touch it.
    await db.readingNotes.update('n1', { genre: '歴史' })
    expect(await saveReadingNote('n1', content({ author: '著者', summary: 'まとめ' }), base, true, 't2')).toBe('updated')
    expect(await db.readingNotes.get('n1')).toMatchObject({ genre: '歴史', summary: 'まとめ', updatedAt: 't2', createdAt: 't1' })
  })

  it('writes nothing when unchanged (opening a note keeps updatedAt)', async () => {
    await saveReadingNote('n1', content(), null, false, 't1')
    expect(await saveReadingNote('n1', content(), normalizeContent(content()), true, 't2')).toBe('unchanged')
    expect((await db.readingNotes.get('n1'))?.updatedAt).toBe('t1')
  })

  it('never saves an empty title', async () => {
    expect(await saveReadingNote('n1', content({ title: '  ' }), null, false)).toBe('unchanged')
    expect(await db.readingNotes.count()).toBe(0)
  })

  it('does not bring back a deleted note (no upsert)', async () => {
    await saveReadingNote('n1', content(), null, false)
    await deleteReadingNote('n1')
    expect(await saveReadingNote('n1', content({ summary: 'x' }), normalizeContent(content()), true)).toBe('deleted')
    expect(await db.readingNotes.count()).toBe(0)
  })

  it('clears an emptied field', async () => {
    await saveReadingNote('n1', content({ note: 'メモ' }), null, false)
    await saveReadingNote('n1', content({ note: '   ' }), normalizeContent(content({ note: 'メモ' })), true)
    expect(await db.readingNotes.get('n1')).not.toHaveProperty('note')
  })

  it('writes progress and finishedDate together, and drops the date below 100', async () => {
    const done = content({ progress: 100, finishedDate: '2026-12-14' })
    await saveReadingNote('n1', done, null, false)
    expect(changedFields(normalizeContent(done), normalizeContent(content({ progress: 90, finishedDate: '2026-12-14' })))).toEqual({
      progress: 90,
      finishedDate: undefined,
    })
    expect(changedFields(normalizeContent(content({ progress: 100, finishedDate: 'a' })), normalizeContent(content({ progress: 100, finishedDate: 'b' })))).toEqual({
      progress: 100,
      finishedDate: 'b',
    })
    await saveReadingNote('n1', content({ progress: 90, finishedDate: '2026-12-14' }), normalizeContent(done), true)
    const row = await db.readingNotes.get('n1')
    expect(row?.progress).toBe(90)
    expect(row).not.toHaveProperty('finishedDate')
  })
})

describe('reading notes in the shared data paths', () => {
  it('a device with only reading notes has records, and the wipe empties them', async () => {
    await saveReadingNote('n1', content(), null, false)
    expect((await summarizeLocalRecords()).hasRecords).toBe(true)
    await clearSyncedTables()
    expect(await db.readingNotes.count()).toBe(0)
  })

  it('round-trips through export and import', async () => {
    await saveReadingNote('n1', content({ progress: 100, finishedDate: '2026-12-01', genre: '歴史' }), null, false, 't1')
    const json = serializeExportEnvelope(await buildExportEnvelope())
    const parsed = parseImportText(json, json.length, db.verno)
    expect(parsed.counts.readingNotes).toBe(1)
    await db.readingNotes.clear()
    await applyImport({ parsed, selection: fullSelection(), range: null, makeBackup: false })
    expect(await row('n1')).toEqual({
      id: 'n1',
      title: '本',
      genre: '歴史',
      progress: 100,
      finishedDate: '2026-12-01',
      createdAt: 't1',
      updatedAt: 't1',
    })
  })

  it('the DB is version 12 with a mutation log for the new table', () => {
    expect(db.verno).toBe(13)
    expect(db.tables.map((t) => t.name)).toEqual(expect.arrayContaining(['readingNotes', '$readingNotes_mutations']))
  })
})
