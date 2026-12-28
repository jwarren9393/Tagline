import { describe, expect, it } from 'vitest'
import {
  computeLineDiff,
  extractSectionTags,
  formatUnifiedDiff,
  revertSection,
} from '@/services/diffService'
import {
  MAX_SONG_VERSIONS,
  createVersionSnapshot,
  formatRestoredLabel,
  pushVersionSnapshot,
  selectVersionSnapshot,
  stripRestoredPrefix,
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
    expect(fromUnsaved.nextVersions[2].label).toBe('Before restore')
  })
})
