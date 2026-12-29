import { describe, expect, it } from 'vitest'
import {
  computeLineDiff,
  diffLyricSections,
  extractSectionTags,
  formatSectionLabel,
  formatUnifiedDiff,
  revertSection,
} from '@/services/diffService'
import {
  MAX_SONG_VERSIONS,
  ORIGINAL_PASTE_LABEL,
  UNSAVED_EDITS_LABEL,
  createVersionSnapshot,
  dedupeReviews,
  dedupeVersions,
  deleteVersion,
  formatPastReviewVersionLabel,
  formatRestoredLabel,
  getDescriptiveVersionLabel,
  getInitialVersionLabel,
  keepCurrentOnlyVersion,
  pushVersionSnapshot,
  resolveVersionReviews,
  selectVersionSnapshot,
  stripRestoredPrefix,
  summarizeVersionDiff,
} from '@/services/versionHistory'

describe('diffService & versionHistory', () => {
  it('computes line diffs and formats unified output', () => {
    const before = `[Verse 1]\nLine one\nLine two`
    const after = `[Verse 1]\nLine one\nLine two updated\nLine three`
    const diff = computeLineDiff(before, after)

    expect(diff.some((d) => d.kind === 'removed' && d.text === 'Line two')).toBe(true)
    expect(diff.some((d) => d.kind === 'added' && d.text === 'Line two updated')).toBe(true)
    expect(diff.some((d) => d.kind === 'added' && d.text === 'Line three')).toBe(true)

    const unified = formatUnifiedDiff(diff, 'Initial', 'Current')
    expect(unified).toContain('--- Initial')
    expect(unified).toContain('+++ Current')
    expect(unified).toContain('- Line two')
    expect(unified).toContain('+ Line two updated')
  })

  it('extracts unique section tags and reverts a single section cleanly', () => {
    const original = `[Verse 1]
Old line A
Old line B

[Chorus]
Original hook`

    const edited = `[Verse 1]
New line A
New line B

[Chorus]
Edited hook`

    expect(extractSectionTags(edited)).toEqual(['[Verse 1]', '[Chorus]'])

    const reverted = revertSection(edited, original, '[Verse 1]')
    expect(reverted).toContain('Old line A')
    expect(reverted).toContain('Old line B')
    expect(reverted).toContain('Edited hook')
  })

  it('caps version history at 20 while preserving the initial snapshot and most recent 19', () => {
    let versions = [] as ReturnType<typeof createVersionSnapshot>[]
    for (let i = 0; i < 25; i++) {
      versions = pushVersionSnapshot(
        versions,
        createVersionSnapshot({
          id: `v${i}`,
          label: i === 0 ? 'Initial' : `Edit ${i}`,
          source: i === 0 ? 'initial' : 'edit',
          result: {
            title: `T${i}`,
            lyrics: `L${i}`,
            stylePrompt: 'pop',
            excludeStyles: '',
          },
        }),
      )
    }

    expect(versions).toHaveLength(MAX_SONG_VERSIONS)
    expect(versions[0].id).toBe('v0')
    expect(versions[1].id).toBe('v6')
    expect(versions[19].id).toBe('v24')
  })

  it('strips nested Restored: prefixes cleanly', () => {
    expect(stripRestoredPrefix('Restored: Restored: Initial Draft')).toBe('Initial Draft')
    expect(formatRestoredLabel('Restored: Restored: Initial Draft')).toBe(
      'Restored: Initial Draft',
    )
    expect(formatRestoredLabel('Initial Draft')).toBe('Restored: Initial Draft')
  })

  it('switches versions repeatedly without duplicating entries or nesting Restored:', () => {
    const v0 = createVersionSnapshot({
      id: 'v0',
      label: 'Initial Draft',
      source: 'initial',
      result: {
        title: 'Midnight',
        lyrics: '[Verse 1]\nFirst draft',
        stylePrompt: 'folk',
        excludeStyles: '',
      },
    })
    const v1 = createVersionSnapshot({
      id: 'v1',
      label: 'Refine 1',
      source: 'refine',
      result: {
        title: 'Midnight',
        lyrics: '[Verse 1]\nSecond draft',
        stylePrompt: 'folk',
        excludeStyles: '',
      },
    })

    // Switching from v1 -> v0 saves no duplicate because v1 is already in versions
    let state = selectVersionSnapshot({
      currentResult: {
        title: v1.title,
        lyrics: v1.lyrics,
        stylePrompt: v1.stylePrompt,
        excludeStyles: v1.excludeStyles,
      },
      versions: [v0, v1],
      selectedVersion: v0,
    })
    expect(state.changed).toBe(true)
    expect(state.nextResult.lyrics).toBe('[Verse 1]\nFirst draft')
    expect(state.nextVersions).toHaveLength(2)

    // Clicking v0 again is a complete no-op
    const repeat = selectVersionSnapshot({
      currentResult: state.nextResult,
      versions: state.nextVersions,
      selectedVersion: v0,
    })
    expect(repeat.changed).toBe(false)
    expect(repeat.nextVersions).toHaveLength(2)

    // Switching back to v1 repeatedly never adds duplicates or "Restored:" entries
    state = selectVersionSnapshot({
      currentResult: repeat.nextResult,
      versions: repeat.nextVersions,
      selectedVersion: v1,
    })
    expect(state.changed).toBe(true)
    expect(state.nextVersions).toHaveLength(2)
    expect(state.nextVersions.some((v) => v.label.includes('Restored:'))).toBe(false)

    // Unsaved edits differing from all versions save at most ONE snapshot of the unsaved state
    const fromUnsaved = selectVersionSnapshot({
      currentResult: {
        title: 'Midnight',
        lyrics: '[Verse 1]\nUnsaved draft',
        stylePrompt: 'folk',
        excludeStyles: '',
      },
      versions: [v0, v1],
      selectedVersion: v0,
    })
    expect(fromUnsaved.changed).toBe(true)
    expect(fromUnsaved.nextResult.lyrics).toBe('[Verse 1]\nFirst draft')
    expect(fromUnsaved.nextVersions).toHaveLength(3)
    expect(fromUnsaved.nextVersions[2].lyrics).toBe('[Verse 1]\nUnsaved draft')
    expect(fromUnsaved.nextVersions[2].label).toBe(UNSAVED_EDITS_LABEL)
  })

  it('dedupeVersions collapses duplicate Restored: chains and preserves distinct versions', () => {
    const initial = {
      id: 'v0',
      label: 'Initial draft',
      createdAt: '2026-12-27T00:00:00.000Z',
      title: 'Midnight',
      lyrics: '[Verse 1]\nFirst draft',
      stylePrompt: 'folk',
      excludeStyles: '',
      source: 'initial' as const,
    }
    const restored1 = {
      ...initial,
      id: 'v1',
      label: 'Restored: Initial draft',
      createdAt: '2026-12-27T00:01:00.000Z',
      source: 'revert' as const,
    }
    const restored2 = {
      ...initial,
      id: 'v2',
      label: 'Restored: Restored: Initial draft',
      createdAt: '2026-12-27T00:02:00.000Z',
      source: 'revert' as const,
    }
    const distinct = {
      id: 'v3',
      label: 'Restored: Verse 2 rewrite',
      createdAt: '2026-12-27T00:03:00.000Z',
      title: 'Midnight',
      lyrics: '[Verse 1]\nUpdated draft',
      stylePrompt: 'folk',
      excludeStyles: '',
      source: 'refine' as const,
    }

    const cleaned = dedupeVersions([initial, restored1, restored2, distinct])
    expect(cleaned).toHaveLength(2)
    expect(cleaned[0].id).toBe('v0')
    expect(cleaned[0].label).toBe('Initial draft')
    expect(cleaned[1].id).toBe('v3')
    expect(cleaned[1].label).toBe('Verse 2 rewrite')

    // Even if a Restored: copy appears earlier, prefer the non-Restored entry
    const reversed = dedupeVersions([restored1, initial])
    expect(reversed).toHaveLength(1)
    expect(reversed[0].id).toBe('v0')
    expect(reversed[0].label).toBe('Initial draft')
  })

  it('deleteVersion removes an entry while preventing deleting the sole remaining version', () => {
    const v0 = createVersionSnapshot({
      id: 'v0',
      label: 'Initial draft',
      result: { title: 'T', lyrics: 'A', stylePrompt: 'folk', excludeStyles: '' },
    })
    const v1 = createVersionSnapshot({
      id: 'v1',
      label: 'Second draft',
      result: { title: 'T', lyrics: 'B', stylePrompt: 'folk', excludeStyles: '' },
    })

    const afterDelete = deleteVersion([v0, v1], 'v1')
    expect(afterDelete).toHaveLength(1)
    expect(afterDelete[0].id).toBe('v0')

    // Cannot delete the last remaining version
    const blocked = deleteVersion(afterDelete, 'v0')
    expect(blocked).toHaveLength(1)
    expect(blocked[0].id).toBe('v0')

    // Keep current only prunes to the matching active result
    const kept = keepCurrentOnlyVersion([v0, v1], {
      title: 'T',
      lyrics: 'B',
      stylePrompt: 'folk',
      excludeStyles: '',
    })
    expect(kept).toHaveLength(1)
    expect(kept[0].id).toBe('v1')
  })

  it('getInitialVersionLabel returns Original paste for direct paste sessions', () => {
    expect(getInitialVersionLabel({ mode: 'generate', isDirectPaste: true })).toBe(
      ORIGINAL_PASTE_LABEL,
    )
    expect(getInitialVersionLabel({ mode: 'rescue', isDirectPaste: true })).toBe(
      ORIGINAL_PASTE_LABEL,
    )
    expect(getInitialVersionLabel({ mode: 'rescue' })).toBe('Initial Rescue')
    expect(getInitialVersionLabel({ mode: 'generate' })).toBe('Initial Draft')
  })

  it('diffLyricSections collapses unchanged sections and isolates added/removed lines per section', () => {
    const before = `[Verse 1]
Old rain on glass
Still the same line

[Verse 2]
Unchanged verse two line

[Chorus]
Original hook line`

    const after = `[Verse 1]
Cold sleet on glass
Still the same line

[Verse 2]
Unchanged verse two line

[Chorus]
Original hook line

[Outro]
Fade on the porch`

    const sections = diffLyricSections(before, after)
    expect(sections).toHaveLength(4)

    expect(sections[0].tag).toBe('[Verse 1]')
    expect(sections[0].status).toBe('modified')
    expect(sections[0].afterContent).toBe('Cold sleet on glass\nStill the same line')
    expect(sections[0].removedLines).toEqual(['Old rain on glass'])
    expect(sections[0].addedLines).toEqual(['Cold sleet on glass'])

    expect(sections[1].tag).toBe('[Verse 2]')
    expect(sections[1].status).toBe('unchanged')
    expect(formatSectionLabel(sections[1].tag)).toBe('Verse 2')

    expect(sections[2].tag).toBe('[Chorus]')
    expect(sections[2].status).toBe('unchanged')

    expect(sections[3].tag).toBe('[Outro]')
    expect(sections[3].status).toBe('added')
    expect(sections[3].addedLines).toEqual(['Fade on the porch'])
  })

  it('getDescriptiveVersionLabel maps edit labels cleanly', () => {
    expect(getDescriptiveVersionLabel('Apply AI Review suggestions')).toBe('AI Review edits')
    expect(getDescriptiveVersionLabel('Before: Apply AI Review suggestions')).toBe(
      'AI Review edits',
    )
    expect(getDescriptiveVersionLabel('Wand: Lyrics')).toBe('Lyrics wand edit')
    expect(getDescriptiveVersionLabel('Wand: Style Prompt')).toBe('Style wand edit')
    expect(getDescriptiveVersionLabel('Wand: Exclude Styles')).toBe('Exclude wand edit')
    expect(getDescriptiveVersionLabel('Wand: Title')).toBe('Title edit')
    expect(getDescriptiveVersionLabel('Refine whole song')).toBe('Refine whole song')
  })

  it('summarizeVersionDiff produces concise changed-section and field summaries', () => {
    const v1 = {
      label: 'Initial Draft',
      title: 'Road',
      lyrics: '[Verse 1]\nA\n\n[Pre-Chorus]\nB\n\n[Chorus]\nC\n\n[Verse 2]\nD',
      stylePrompt: 'folk',
      excludeStyles: '',
    }
    const v2 = {
      label: 'AI Review edits',
      title: 'Road',
      lyrics: '[Verse 1]\nA\n\n[Pre-Chorus]\nB\n\n[Chorus]\nC2\n\n[Verse 2]\nD2',
      stylePrompt: 'folk',
      excludeStyles: '',
    }
    const v3 = {
      label: 'AI Review edits',
      title: 'Road',
      lyrics: '[Verse 1]\nA2\n\n[Pre-Chorus]\nB2\n\n[Chorus]\nC2\n\n[Verse 2]\nD3',
      stylePrompt: 'folk',
      excludeStyles: '',
    }
    const v4 = {
      label: 'Style wand edit',
      title: 'Road',
      lyrics: v3.lyrics,
      stylePrompt: 'gritty indie folk, brushed snare',
      excludeStyles: '',
    }

    expect(summarizeVersionDiff(v1, v2)).toBe('Chorus, V2')
    expect(summarizeVersionDiff(v2, v3)).toBe('V1, Pre-Chorus, V2')
    // Style wand edit shouldn't redundantly append "(Style)"
    expect(summarizeVersionDiff(v3, v4)).toBe('')
  })

  it('resolveVersionReviews binds reviews by versionId and deduplicates active review out of pastReviews', () => {
    const r1 = {
      id: 'rev-1',
      score: 72,
      maxScore: 100,
      summary: 'V1 notes',
      strengths: ['Warm'],
      fixes: ['Fix V1'],
      ranAt: '2026-12-29T01:00:00.000Z',
      reviewedAt: '2026-12-29T01:00:00.000Z',
      reviewedVersionId: 'v1',
      reviewedVersionLabel: 'Initial Draft',
    }
    const r2 = {
      id: 'rev-2',
      score: 84,
      maxScore: 100,
      summary: 'V2 notes',
      strengths: ['Punchier chorus'],
      fixes: ['Trim bridge'],
      ranAt: '2026-12-29T02:00:00.000Z',
      reviewedAt: '2026-12-29T02:00:00.000Z',
      reviewedVersionId: 'v2',
      reviewedVersionLabel: 'AI Review edits',
    }

    // Even if r2 appears in both llmJudge and reviewHistory, it never duplicates
    const onV2 = resolveVersionReviews({
      llmJudge: r2,
      reviewHistory: [r2, r1],
      activeVersionId: 'v2',
    })
    expect(onV2.activeReview?.id).toBe('rev-2')
    expect(onV2.pastReviews.map((r) => r.id)).toEqual(['rev-1'])

    // On v3 (no review yet), activeReview is null and both r2 & r1 are in pastReviews
    const onV3 = resolveVersionReviews({
      llmJudge: r2,
      reviewHistory: [r1],
      activeVersionId: 'v3',
    })
    expect(onV3.activeReview).toBeNull()
    expect(onV3.pastReviews.map((r) => r.id)).toEqual(['rev-2', 'rev-1'])

    // dedupeReviews merges appliedAt when duplicate exists
    const merged = dedupeReviews([r1, { ...r1, appliedAt: '2026-12-29T01:05:00.000Z' }])
    expect(merged).toHaveLength(1)
    expect(merged[0].appliedAt).toBe('2026-12-29T01:05:00.000Z')

    const versions = [
      createVersionSnapshot({
        id: 'v1',
        label: 'Initial Draft',
        result: { title: 'T', lyrics: 'A', stylePrompt: 's', excludeStyles: '' },
      }),
      createVersionSnapshot({
        id: 'v2',
        label: 'AI Review edits',
        result: { title: 'T', lyrics: 'B', stylePrompt: 's', excludeStyles: '' },
      }),
    ]
    expect(formatPastReviewVersionLabel(r2, versions)).toBe('v2 (AI Review edits)')
  })
})
