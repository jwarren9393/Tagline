import { db, type TaglineDatabase } from '@/db/taglineDb'
import type { VoiceMemoRecord } from '@/types/tagline'

const PREFERRED_AUDIO_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const

/**
 * Selects the best MediaRecorder audio MIME type supported by the current browser.
 */
export function selectSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return ''
  }
  for (const candidate of PREFERRED_AUDIO_TYPES) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate
    }
  }
  return ''
}

export function isVoiceRecordingSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  )
}

export function formatDurationMs(durationMs?: number): string {
  if (!durationMs || durationMs <= 0) return '0:00'
  const totalSeconds = Math.floor(durationMs / 1000)
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export async function saveVoiceMemo(
  memo: VoiceMemoRecord,
  database: TaglineDatabase = db,
): Promise<void> {
  await database.voiceMemos.put(memo)
}

export async function listVoiceMemosForDraft(
  draftId: string,
  database: TaglineDatabase = db,
): Promise<VoiceMemoRecord[]> {
  const rows = await database.voiceMemos.where('draftId').equals(draftId).toArray()
  return rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

export async function deleteVoiceMemo(
  memoId: string,
  database: TaglineDatabase = db,
): Promise<void> {
  await database.voiceMemos.delete(memoId)
}
