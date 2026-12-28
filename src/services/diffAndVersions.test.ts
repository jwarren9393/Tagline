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
  pushVersionSnapshot,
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
})
