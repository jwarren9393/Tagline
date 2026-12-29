import type { GenerationResult, SongVersion } from '@/types/tagline'

export const MAX_SONG_VERSIONS = 20
export const ORIGINAL_PASTE_LABEL = 'Original paste'
export const UNSAVED_EDITS_LABEL = 'Unsaved edits'

/**
 * Returns the initial version label for a session based on how it started.
 */
export function getInitialVersionLabel(idea: {
  mode?: string
  isDirectPaste?: boolean
}): string {
  if (idea.isDirectPaste) return ORIGINAL_PASTE_LABEL
  return idea.mode === 'rescue' ? 'Initial Rescue' : 'Initial Draft'
}

/**
 * Normalizes a pending change label into a clear, descriptive version name
 * describing the edit that produced the snapshot.
 */
export function getDescriptiveVersionLabel(rawLabel: string): string {
  const cleaned = rawLabel
    .replace(/^(?:Restored:\s*)+/i, '')
    .replace(/^Before:\s*/i, '')
    .trim()
  if (!cleaned) return 'Edited draft'

  const lower = cleaned.toLowerCase()
  if (lower.includes('ai review')) return 'AI Review edits'
  if (lower.includes('refine whole song')) return 'Refine whole song'
  if (lower.startsWith('wand:')) {
    const field = lower.replace(/^wand:\s*/, '').trim()
    if (field.includes('lyric')) return 'Lyrics wand edit'
    if (field.includes('exclude')) return 'Exclude wand edit'
    if (field.includes('style')) return 'Style wand edit'
    if (field.includes('title')) return 'Title edit'
    if (field.includes('idea')) return 'Idea wand edit'
    const rawField = cleaned.replace(/^wand:\s*/i, '').trim()
    return rawField ? `${rawField} wand edit` : 'Wand edit'
  }
  if (lower.includes('re-rescue')) return 'Re-rescue draft'
  if (lower.includes('regenerated')) return 'Regenerated draft'
  return cleaned
}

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
    label: stripRestoredPrefix(params.label) || 'Version',
    createdAt: params.createdAt ?? new Date().toISOString(),
    title: params.result.title,
    lyrics: params.result.lyrics,
    stylePrompt: params.result.stylePrompt,
    excludeStyles: params.result.excludeStyles,
    notes: params.result.notes,
    source: params.source ?? 'edit',
  }
}

export function stripRestoredPrefix(label: string): string {
  return label.replace(/^(?:Restored:\s*)+/i, '').trim()
}

export function formatRestoredLabel(label: string): string {
  const base = stripRestoredPrefix(label)
  return `Restored: ${base || 'Version'}`
}

function isRestoredLabel(label: string): boolean {
  return /^Restored:\s*/i.test(label.trim())
}

function versionContentKey(
  v: Pick<SongVersion, 'lyrics' | 'stylePrompt' | 'excludeStyles'>,
): string {
  return `${v.lyrics}\u0000${v.stylePrompt}\u0000${v.excludeStyles}`
}

/**
 * Normalizes labels by stripping any repeated `Restored: ` prefixes and removes
 * duplicate versions that share identical `lyrics`, `stylePrompt`, and `excludeStyles`,
 * preferring the earliest non-`Restored:` entry over any `Restored:` copy.
 */
export function dedupeVersions(versions: readonly SongVersion[]): SongVersion[] {
  const chosenByKey = new Map<string, { version: SongVersion; isRestored: boolean; index: number }>()

  for (let i = 0; i < versions.length; i++) {
    const raw = versions[i]
    const key = versionContentKey(raw)
    const rawIsRestored = isRestoredLabel(raw.label)
    const cleanedLabel = stripRestoredPrefix(raw.label) || 'Version'
    const cleaned: SongVersion =
      cleanedLabel === raw.label ? raw : { ...raw, label: cleanedLabel }

    const existing = chosenByKey.get(key)
    if (!existing) {
      chosenByKey.set(key, { version: cleaned, isRestored: rawIsRestored, index: i })
      continue
    }

    // Prefer the earliest real (non-Restored) entry over any Restored: copy.
    if (existing.isRestored && !rawIsRestored) {
      chosenByKey.set(key, { version: cleaned, isRestored: false, index: existing.index })
    }
  }

  return Array.from(chosenByKey.values())
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.version)
}

export function didVersionsChange(
  before: readonly SongVersion[],
  after: readonly SongVersion[],
): boolean {
  if (before.length !== after.length) return true
  for (let i = 0; i < before.length; i++) {
    if (before[i].id !== after[i].id || before[i].label !== after[i].label) {
      return true
    }
  }
  return false
}

/**
 * Removes a single version by id while preventing deletion of the sole remaining version.
 */
export function deleteVersion(
  versions: readonly SongVersion[],
  versionId: string,
): SongVersion[] {
  if (versions.length <= 1) return [...versions]
  const next = versions.filter((v) => v.id !== versionId)
  return next.length === 0 ? [...versions] : next
}

/**
 * Prunes version history down to a single snapshot representing the current result.
 */
export function keepCurrentOnlyVersion(
  versions: readonly SongVersion[],
  currentResult: GenerationResult,
  now?: string,
): SongVersion[] {
  const deduped = dedupeVersions(versions)
  const matching = deduped.find((v) => isSameResultSnapshot(v, currentResult))
  if (matching) return [matching]
  return [
    createVersionSnapshot({
      result: currentResult,
      label: 'Current draft',
      source: 'edit',
      createdAt: now,
    }),
  ]
}

/**
 * Deduplicates, appends a version snapshot, and caps total count at MAX_SONG_VERSIONS (20),
 * always keeping the initial version (index 0) plus the most recent (cap - 1).
 */
export function pushVersionSnapshot(
  versions: readonly SongVersion[],
  snapshot: SongVersion,
  cap = MAX_SONG_VERSIONS,
): SongVersion[] {
  const deduped = dedupeVersions([...versions, snapshot])
  if (deduped.length <= cap) return deduped
  if (cap <= 1) return [deduped[deduped.length - 1]]
  return [deduped[0], ...deduped.slice(deduped.length - (cap - 1))]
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
  const cleanVersions = dedupeVersions(versions)
  if (isSameResultSnapshot(selectedVersion, currentResult)) {
    return {
      nextResult: currentResult,
      nextVersions: cleanVersions,
      changed: false,
    }
  }

  const nextResult = applyVersionToResult(currentResult, selectedVersion)
  const currentAlreadySaved = cleanVersions.some((v) =>
    isSameResultSnapshot(v, currentResult),
  )

  let nextVersions = cleanVersions
  if (!currentAlreadySaved) {
    const unsavedSnap = createVersionSnapshot({
      result: currentResult,
      label: UNSAVED_EDITS_LABEL,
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
