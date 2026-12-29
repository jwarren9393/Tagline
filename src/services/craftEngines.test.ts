import { describe, expect, it } from 'vitest'
import { getAllClicheTerms, kClicheFamilies } from '@/data/clicheFamilies'
import { genreById, genresOrdered, kGenreTemplates, kMoodOptions, moodsOrdered } from '@/data/genreTemplates'
import { kGoodLyricsFixture } from '@/data/evalFixtures'
import { SystemPrompts } from '@/prompts/systemPrompts'
import {
  ClicheDetector,
  detectConsecutiveSubjectVerbLines,
  formatLocalCraftFlagsForPrompt,
} from '@/services/clicheDetector'
import { LineLockService } from '@/services/lineLockService'
import { SunoLimits, sanitizeExcludeStyles, sanitizeStylePrompt } from '@/services/sunoLimits'
import { SyllableAnalyzer } from '@/services/syllableAnalyzer'
import { TrackMatch } from '@/services/trackMatch'

describe('SyllableAnalyzer', () => {
  it('counts words and ignores parenthetical ad-libs in lines', () => {
    expect(SyllableAnalyzer.countWord('')).toBe(0)
    expect(SyllableAnalyzer.countWord('home')).toBe(1)
    expect(SyllableAnalyzer.countWord('together')).toBeGreaterThanOrEqual(2)
    expect(SyllableAnalyzer.countLine('Don’t say it out loud (oh yeah yeah)')).toBe(
      SyllableAnalyzer.countLine('Don’t say it out loud'),
    )
  })

  it('flags inconsistent sections and rushing lines', () => {
    const lyrics = `[Verse 1]
Hi
This is a really extraordinarily long lyric line that definitely goes way past sixteen syllables on Suno
`
    const feedback = SyllableAnalyzer.analyze(lyrics)
    expect(feedback.sectionSummaries).toHaveLength(1)
    expect(feedback.sectionSummaries[0].isInconsistent).toBe(true)
    expect(feedback.syllableNotes.some((n) => n.includes('syllable spread'))).toBe(true)
    expect(feedback.syllableNotes.some((n) => n.includes('may rush'))).toBe(true)

    const lineMap = SyllableAnalyzer.analyzeLines(lyrics)
    expect(lineMap.get(2)?.isOutlier).toBe(true)
  })

  it('skips ad-lib-only lines and omits all-ad-lib sections', () => {
    const lyrics = `[Intro]
(Momma, Momma)
(Oh, oh)

[Bridge]
(These hands are steady now)
We drove past the empty station gate
Hold the wheel until the morning breaks

[Outro]
(Oh, oh)
Safe home at last tonight
`
    const feedback = SyllableAnalyzer.analyze(lyrics)
    const tags = feedback.sectionSummaries.map((s) => s.tag)
    expect(tags).not.toContain('[Intro]')
    expect(tags).toEqual(['[Bridge]', '[Outro]'])

    const bridge = feedback.sectionSummaries[0]
    expect(bridge.min).toBeGreaterThan(0)
    expect(bridge.lineCounts).toHaveLength(2)

    const outro = feedback.sectionSummaries[1]
    expect(outro.min).toBeGreaterThan(0)
    expect(outro.lineCounts).toHaveLength(1)

    const lineMap = SyllableAnalyzer.analyzeLines(lyrics)
    expect(lineMap.has(1)).toBe(false)
    expect(lineMap.has(5)).toBe(false)
    expect(lineMap.has(10)).toBe(false)
  })
})

describe('ClicheDetector', () => {
  it('detects classic and AI pastiche clichés while skipping tags', () => {
    const lyrics = `[Verse 1]
Cold linoleum under bare feet
My heart is broken in the neon lights
`
    const hits = ClicheDetector.scan(lyrics)
    expect(hits.some((h) => h.term === 'cold linoleum')).toBe(true)
    expect(hits.some((h) => h.term === 'neon lights')).toBe(true)
    expect(kClicheFamilies.length).toBeGreaterThanOrEqual(24)
    expect(getAllClicheTerms().length).toBeGreaterThan(110)
  })

  it('detects Tier-2 AI breakup prop closet clichés without false positives on the good fixture', () => {
    expect(ClicheDetector.scan(kGoodLyricsFixture)).toEqual([])

    const propClosetLyrics = `[Verse 1]
Rain on the window glass won't stop tonight
Screen door closing soft behind my back
Phone face-down beside your coffee mug
Cold side of the bed and an empty chair
Sitting on the porch waiting in the dark
Jaw clenched, knuckles turn white, gripping the counter
Holding a ghost in both my hands, time to turn the page
Nobody has to know I drink too fast at every table
`
    const hits = ClicheDetector.scan(propClosetLyrics)
    const terms = hits.map((h) => h.term)
    expect(terms).toContain('window glass')
    expect(terms).toContain('screen door')
    expect(terms).toContain('phone face-down')
    expect(terms).toContain('your coffee mug')
    expect(terms).toContain('cold side of the bed')
    expect(terms).toContain('empty chair')
    expect(terms).toContain('porch (empty/waiting)')
    expect(terms).toContain('jaw clenched')
    expect(terms).toContain('knuckles turn white')
    expect(terms).toContain('gripping the counter')
    expect(terms).toContain('ghost in both my hands')
    expect(terms).toContain('turn the page')
    expect(terms).toContain('nobody has to know')
    expect(terms).toContain('drink too fast')
    expect(terms).toContain('at every table')
  })

  it('flags 3+ consecutive "I + verb" diary narration lines within a section', () => {
    expect(detectConsecutiveSubjectVerbLines(kGoodLyricsFixture)).toEqual([])

    const diaryLyrics = `[Verse 1]
I straightened up the pillows on the couch
I turned away before you saw me cry
I held my breath until the motor died
I let the silence settle in the room

[Chorus]
Ten years gone in one long night
I tried to laugh
I missed the sign
`
    const runs = detectConsecutiveSubjectVerbLines(diaryLyrics)
    expect(runs).toHaveLength(1)
    expect(runs[0].sectionTag).toBe('[Verse 1]')
    expect(runs[0].lines).toHaveLength(4)
    expect(runs[0].startLineIndex).toBe(2)
    expect(runs[0].endLineIndex).toBe(5)

    const report = formatLocalCraftFlagsForPrompt(diaryLyrics)
    expect(report).toContain('LOCAL DETECTOR FLAGS')
    expect(report).toContain('[Verse 1]')
    expect(report).toContain('I straightened up the pillows on the couch')
  })
})

describe('LineLockService', () => {
  it('parses lines with section context and formats prompt blocks', () => {
    const lyrics = `[Verse 1]
First line
Second line

[Chorus]
Hook line
`
    const parsed = LineLockService.parseLines(lyrics)
    const hook = parsed.find((l) => l.text === 'Hook line')
    expect(hook?.sectionTag).toBe('[Chorus]')
    expect(hook?.sectionLineIndex).toBe(0)

    const block = LineLockService.formatLocksPromptBlock([
      { lineIndex: 5, sectionTag: '[Chorus]', sectionLineIndex: 0, text: 'Hook line' },
    ])
    expect(block).toContain('LOCKED LINES')
    expect(block).toContain('[Chorus] "Hook line"')
  })

  it('restores drifted locked lines by similarity, index, or append', () => {
    const locks = [
      {
        lineIndex: 1,
        sectionTag: '[Verse 1]',
        sectionLineIndex: 0,
        text: 'You left your jacket on my chair',
      },
    ]
    const drifted = `[Verse 1]
You left that blue jacket on the chair
I kept on staring at the wall
`
    const restored = LineLockService.restoreLockedLines(drifted, locks)
    expect(restored).toContain('You left your jacket on my chair')
    expect(restored).not.toContain('You left that blue jacket on the chair')
  })
})

describe('SunoLimits', () => {
  it('evaluates normal, warning, and overLimit levels', () => {
    expect(SunoLimits.evaluateStyle('a'.repeat(100)).level).toBe('normal')
    expect(SunoLimits.evaluateStyle('a'.repeat(900)).level).toBe('warning')
    expect(SunoLimits.evaluateStyle('a'.repeat(1001)).level).toBe('overLimit')
    expect(SunoLimits.evaluateExclude('a'.repeat(950)).label).toBe('950 / 1000')
    expect(SunoLimits.evaluateLyrics('a'.repeat(4200)).level).toBe('warning')
    expect(SunoLimits.evaluateLyrics('a'.repeat(5001)).level).toBe('overLimit')
  })

  it('sanitizes leaked lyric-craft terms out of Exclude Styles while keeping sonic tags', () => {
    const dirty =
      'EDM, cliché metaphors, trap, overwrought melodrama, explicit lyrics, auto-tune, prop-list filler, cheesy lyrics, lyric soprano, spoken word, heavy distortion'
    expect(sanitizeExcludeStyles(dirty)).toBe(
      'EDM, trap, auto-tune, lyric soprano, spoken word, heavy distortion',
    )
    expect(sanitizeExcludeStyles('cliché breakup imagery, purple prose')).toBe('')
  })

  it('strips track durations from Style Prompts while preserving BPM, eras, genre, and vocals', () => {
    expect(
      sanitizeStylePrompt('90s southern soul ballad, 60 BPM, 285s, smoky baritone, 240 sec, 4:45'),
    ).toBe('90s southern soul ballad, 60 BPM, smoky baritone')
    expect(
      sanitizeStylePrompt('indie rock, (285s), duration: 4:45, 1980s gated snare, 120 BPM, 4/4'),
    ).toBe('indie rock, 1980s gated snare, 120 BPM, 4/4')
    expect(sanitizeStylePrompt('2000s neo-soul, airy alto, 300 seconds')).toBe(
      '2000s neo-soul, airy alto',
    )
    expect(sanitizeStylePrompt('60 BPM, 285s')).toBe('60 BPM')
  })
})

describe('TrackMatch', () => {
  it('matches exact, feat/remix suffixes, and rejects substring traps', () => {
    expect(TrackMatch.titleMatches('Red (feat. X)', 'Red')).toBe(true)
    expect(TrackMatch.titleMatches('Red - Live', 'Red')).toBe(true)
    expect(TrackMatch.titleMatches('Fortunate', 'Unfortunate')).toBe(false)
    expect(TrackMatch.titleMatches('Everything I Need', 'Red')).toBe(false)
    expect(TrackMatch.artistMatches('Taylor Swift', 'taylor')).toBe(true)
    expect(TrackMatch.isJunkCover('Karaoke Tribute Version')).toBe(true)
    expect(TrackMatch.isJunkCover('Original Studio Master')).toBe(false)
  })
})

describe('SystemPrompts & genreTemplates', () => {
  it('keeps prompt content and cliché injection intact', () => {
    expect(SystemPrompts.clicheListForPrompt).toContain('cold linoleum')
    expect(SystemPrompts.draftLyricsSystem()).toContain('LYRIC CRAFT RULES')
    expect(SystemPrompts.draftLyricsSystemVariantB()).toContain('VARIANT B EMPHASIS')
    expect(SystemPrompts.rescueRewriteSystem()).toContain('Lyric Rescue rewriter')
    expect(SystemPrompts.regenerateSectionSystem('[Bridge]')).toContain('[Bridge]')
  })

  it('orders favorite genres and moods first', () => {
    expect(genreById('indie_folk')?.label).toBe('Indie Folk')
    expect(kGenreTemplates.length).toBeGreaterThan(40)
    const genres = genresOrdered(new Set(['trap']))
    expect(genres[0].id).toBe('trap')
    expect(kMoodOptions.length).toBeGreaterThan(30)
    const moods = moodsOrdered(new Set(['Wry']))
    expect(moods[0]).toBe('Wry')
  })
})
