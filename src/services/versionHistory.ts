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

export function stripRestoredPrefix(label: string): string {
  return label.replace(/^(?:Restored:\s*)+/i, '').trim()
}

export function formatRestoredLabel(label: string): string {
  const base = stripRestoredPrefix(label)
  return `Restored: ${base || 'Version'}`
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

/**
 * Switches the active result to a selected version without creating duplicate
 * snapshots or recursive "Restored: Restored:" labels.
 *
 * - If the current result already matches the selected version: no-op.
 * - If the current result differs and has unsaved edits not yet in `versions`,
 *   saves at most one snapshot of the current unsaved state (never duplicating
 *   the selected version).
 */
export function selectVersionSnapshot(params: {
  currentResult: GenerationResult
  versions: readonly SongVersion[]
  selectedVersion: SongVersion
  now?: string
  cap?: number
}): {
  nextResult: GenerationResult
  nextVersions: SongVersion[]
  changed: boolean
} {
  const { currentResult, versions, selectedVersion, now, cap = MAX_SONG_VERSIONS } = params
  if (isSameResultSnapshot(selectedVersion, currentResult)) {
    return {
      nextResult: currentResult,
      nextVersions: [...versions],
      changed: false,
    }
  }

  const nextResult = applyVersionToResult(currentResult, selectedVersion)
  const currentAlreadySaved = versions.some((v) => isSameResultSnapshot(v, currentResult))

  let nextVersions = [...versions]
  if (!currentAlreadySaved) {
    const unsavedSnap = createVersionSnapshot({
      result: currentResult,
      label: 'Before restore',
      source: 'edit',
      createdAt: now,
    })
    nextVersions = pushVersionSnapshot(nextVersions, unsavedSnap, cap)
  }

  return {
    nextResult,
    nextVersions,
    changed: true,
  }
}
