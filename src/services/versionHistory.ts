import type { GenerationResult, SongVersion } from '@/types/tagline'

export const MAX_SONG_VERSIONS = 20

/**
 * Create a SongVersion snapshot from a GenerationResult.
 */
export function createVersionSnapshot(params: {
  result: Pick<GenerationResult, 'title' | 'lyrics' | 'stylePrompt' | 'excludeStyles' | 'notes'>
  label: string
  source?: SongVersion['source']
  id?: string
  createdAt?: string
}): SongVersion {
  return {
    id: params.id ?? `ver_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    label: params.label,
    createdAt: params.createdAt ?? new Date().toISOString(),
    title: params.result.title,
    lyrics: params.result.lyrics,
    stylePrompt: params.result.stylePrompt,
    excludeStyles: params.result.excludeStyles,
    notes: params.result.notes,
    source: params.source ?? 'edit',
  }
}

/**
 * Appends a version snapshot and caps total count at MAX_SONG_VERSIONS (20),
 * always keeping the initial version (index 0) plus the most recent (cap - 1).
 */
export function pushVersionSnapshot(
  versions: readonly SongVersion[],
  snapshot: SongVersion,
  cap = MAX_SONG_VERSIONS,
): SongVersion[] {
  const next = [...versions, snapshot]
  if (next.length <= cap) return next
  if (cap <= 1) return [next[next.length - 1]]
  return [next[0], ...next.slice(next.length - (cap - 1))]
}

export function applyVersionToResult(
  current: GenerationResult,
  version: SongVersion,
): GenerationResult {
  return {
    ...current,
    title: version.title,
    lyrics: version.lyrics,
    stylePrompt: version.stylePrompt,
    excludeStyles: version.excludeStyles,
    notes: version.notes ?? current.notes,
  }
}

export function isSameResultSnapshot(
  a: Pick<SongVersion, 'title' | 'lyrics' | 'stylePrompt' | 'excludeStyles'>,
  b: Pick<GenerationResult, 'title' | 'lyrics' | 'stylePrompt' | 'excludeStyles'>,
): boolean {
  return (
    a.title === b.title &&
    a.lyrics === b.lyrics &&
    a.stylePrompt === b.stylePrompt &&
    a.excludeStyles === b.excludeStyles
  )
}
