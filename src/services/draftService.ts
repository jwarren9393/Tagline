import { db, type TaglineDatabase } from '@/db/taglineDb'
import { DEFAULT_BPM } from '@/services/metronome'
import type { SongwritingDraft } from '@/types/tagline'

export function createBlankDraft(title = 'Untitled Draft'): SongwritingDraft {
  const now = new Date().toISOString()
  return {
    id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title,
    lyrics: '[Verse 1]\n\n[Chorus]\n',
    boneyard: '',
    notes: '',
    bpm: DEFAULT_BPM,
    createdAt: now,
    updatedAt: now,
  }
}

export async function listDrafts(database: TaglineDatabase = db): Promise<SongwritingDraft[]> {
  const rows = await database.drafts.toArray()
  return rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

export async function saveDraft(
  draft: SongwritingDraft,
  database: TaglineDatabase = db,
): Promise<SongwritingDraft> {
  const updated: SongwritingDraft = {
    ...draft,
    title: draft.title.trim() || 'Untitled Draft',
    updatedAt: new Date().toISOString(),
  }
  await database.drafts.put(updated)
  return updated
}

export async function deleteDraftWithMemos(
  draftId: string,
  database: TaglineDatabase = db,
): Promise<void> {
  await database.transaction('rw', database.drafts, database.voiceMemos, async () => {
    await database.voiceMemos.where('draftId').equals(draftId).delete()
    await database.drafts.delete(draftId)
  })
}
