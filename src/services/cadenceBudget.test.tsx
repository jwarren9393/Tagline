// @vitest-environment happy-dom
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NewSongIntake, RescueIntake } from '@/components/IntakeForms'
import { db, saveSettings, setApiKey } from '@/db/taglineDb'
import {
  detectOverlongLines,
  extractGrooveFeelCues,
  formatCadenceBudgetBlock,
  formatCadenceHintChip,
  resolveCadenceBudget,
  resolveEffectiveBpm,
} from '@/services/cadenceBudget'
import { buildFieldWandUserPrompt } from '@/services/fieldWand'
import { LlmJudge } from '@/services/llmJudge'
import { LyricPipeline } from '@/services/lyricPipeline'
import { NanoGptClient, type ChatRequestOptions } from '@/services/nanogptClient'
import type { InspirationDna, LyricRescueInput, SongIdea } from '@/types/tagline'

interface RecordedCall {
  system: string
  user: string
}

function makeFakeClient(
  handler: (opts: ChatRequestOptions, idx: number) => string | Promise<string>,
): { client: NanoGptClient; calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  const client = new NanoGptClient()
  vi.spyOn(client, 'chat').mockImplementation(async (opts: ChatRequestOptions) => {
    const idx = calls.length
    calls.push({ system: opts.system, user: opts.user })
    const out = await handler(opts, idx)
    opts.onToken?.(out)
    return out
  })
  return { client, calls }
}

const sampleDnaWithBpm: InspirationDna = {
  artist: 'Ref Artist',
  songTitle: 'Ref Song',
  summary: 'Warm slow soul groove',
  audioProfile: {
    source: 'deezer',
    bpm: 68,
  },
  borrow: {
    vocals: true,
    soundGroove: true,
    tempoBpm: true,
    lyricCadence: true,
  },
}

describe('cadenceBudget', () => {
  beforeEach(async () => {
    await Promise.all([db.kv.clear(), db.sessions.clear()])
    await setApiKey('sk-test')
    await saveSettings({
      nanogpt_model: 'primary/model',
      nanogpt_split_model_enabled: true,
      nanogpt_fast_model: 'fast/model',
    })
  })

  it('resolves effective BPM in strict priority order: targetBpm > borrowed DNA > style text', () => {
    expect(
      resolveEffectiveBpm({
        targetBpm: 62,
        inspiration: sampleDnaWithBpm,
        referenceVibes: '84 BPM warm soul',
        originalStyle: '98 bpm indie',
        stylePrompt: '112 bpm pop',
      }),
    ).toEqual({ bpm: 62, source: 'target' })

    expect(
      resolveEffectiveBpm({
        targetBpm: null,
        inspiration: sampleDnaWithBpm,
        referenceVibes: '84 BPM warm soul',
        stylePrompt: '112 bpm pop',
      }),
    ).toEqual({ bpm: 68, source: 'dna' })

    // When DNA tempoBpm borrow is toggled off, falls through to text regex
    expect(
      resolveEffectiveBpm({
        targetBpm: null,
        inspiration: {
          ...sampleDnaWithBpm,
          borrow: { ...sampleDnaWithBpm.borrow!, tempoBpm: false },
        },
        referenceVibes: '84 BPM warm soul',
        stylePrompt: '112 bpm pop',
      }),
    ).toEqual({ bpm: 84, source: 'style' })

    expect(
      resolveEffectiveBpm({
        originalStyle: '6/8 gospel ballad, 64 bpm',
      }),
    ).toEqual({ bpm: 64, source: 'style' })

    expect(
      resolveEffectiveBpm({
        stylePrompt: 'warm analog soul, 120BPM, brushed snare',
      }),
    ).toEqual({ bpm: 120, source: 'style' })

    expect(resolveEffectiveBpm({ stylePrompt: 'indie folk acoustic' })).toEqual({
      bpm: null,
      source: 'none',
    })
  })

  it('computes BPM tier budgets and handles rap/hip-hop/spoken-word exceptions', () => {
    const slow = resolveCadenceBudget({
      targetBpm: 64,
      stylePrompt: '6/8 sway southern soul ballad, melisma',
    })!
    expect(slow.tier).toBe('slow_ballad')
    expect(slow.targetMin).toBe(5)
    expect(slow.targetMax).toBe(8)
    expect(slow.hardCeiling).toBe(10)
    expect(formatCadenceHintChip(slow)).toBe('Slow ballad · ~5–8 syl/line')
    expect(extractGrooveFeelCues('6/8 sway half-time soul ballad')).toEqual(
      expect.arrayContaining(['6/8 sway', 'half-time', 'ballad', 'soul']),
    )

    const mid = resolveCadenceBudget({ targetBpm: 92 })!
    expect(mid.tier).toBe('mid_tempo')
    expect(mid.targetMin).toBe(7)
    expect(mid.targetMax).toBe(10)
    expect(mid.hardCeiling).toBe(13)

    const upbeat = resolveCadenceBudget({ targetBpm: 118, stylePrompt: 'four-on-the-floor' })!
    expect(upbeat.tier).toBe('upbeat')
    expect(upbeat.targetMin).toBe(8)
    expect(upbeat.targetMax).toBe(12)
    expect(upbeat.hardCeiling).toBe(15)

    const fast = resolveCadenceBudget({ targetBpm: 142 })!
    expect(fast.tier).toBe('fast_rap')
    expect(fast.hardCeiling).toBeNull()

    const rapSlow = resolveCadenceBudget({
      targetBpm: 72,
      genreLabel: 'Trap / Hip-Hop',
      stylePrompt: 'boom-bap rap, stripped back',
    })!
    expect(rapSlow.tier).toBe('fast_rap')
    expect(rapSlow.isRapOrSpoken).toBe(true)
    expect(rapSlow.hardCeiling).toBeNull()
    expect(formatCadenceHintChip(rapSlow)).toBe('Rap / spoken · pocket-led phrasing')

    const block = formatCadenceBudgetBlock(slow)
    expect(block).toContain('64 BPM')
    expect(block).toContain('5–8 syllables/line')
    expect(block).toContain('hard flag ceiling: 10')
    expect(block).toContain('melisma')
    expect(block).toContain('realDetails')
  })

  it('flags overlong 14-16 syllable lines on a 64 BPM soul ballad while skipping [Tags] and (ad-libs)', () => {
    const budget = resolveCadenceBudget({
      targetBpm: 64,
      stylePrompt: 'slow soul ballad, 64 BPM',
    })!
    const lyrics = `[Verse 1]
(mm, oh yeah, take your time now)
Hold on right here
I remember sitting outside wondering if you would ever call me back tonight
(yeah, yeah, oh lord have mercy on me now)
Still waiting on the porch step wondering where all the honest years went away

[Chorus]
Stay right here with me`

    const hits = detectOverlongLines(lyrics, budget)
    expect(hits).toHaveLength(2)
    expect(hits[0].lineNumber).toBe(4)
    expect(hits[0].sectionTag).toBe('[Verse 1]')
    expect(hits[0].syllables).toBeGreaterThan(10)
    expect(hits[1].lineNumber).toBe(6)
    expect(hits[1].syllables).toBeGreaterThan(10)

    // Rap/pocket budget must not falsely flag ballad-overlong lines
    const rapBudget = resolveCadenceBudget({ targetBpm: 90, stylePrompt: 'hip-hop rap' })!
    expect(detectOverlongLines(lyrics, rapBudget)).toEqual([])
  })

  it('injects CadenceBudget into Generate passes and flagged overlong lines into optimize', async () => {
    const wordyDraft = `[Verse 1]
I remember sitting outside wondering if you would ever call me back tonight
Hold on right here
[Chorus]
Stay with me`

    const idea: SongIdea = {
      rawIdea: 'A late-night soul ballad pleading to pause before walking out',
      targetBpm: 64,
      referenceVibes: '6/8 sway, southern soul ballad, warm organ',
      realDetails: 'She told me "don\'t leave the engine runnin\'"',
    }

    const { client, calls } = makeFakeClient((opts, idx) => {
      if (opts.system.includes('briefing editor')) return '{"title_ideas":["Wait"]}'
      if (opts.system.includes('song architect')) return '{"song_promise":"Holding the door"}'
      if (idx === 2 || idx === 3) return wordyDraft
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({
          title: 'Stay Right Here',
          lyrics: '[Verse 1]\nHold on right here\n[Chorus]\nStay with me',
          notes: 'Trimmed.',
        })
      }
      if (opts.system.includes('Style prompt engineer')) {
        return JSON.stringify({ style: 'southern soul ballad, 64 BPM', exclude_styles: 'EDM' })
      }
      return wordyDraft
    })

    const pipeline = new LyricPipeline(client)
    await pipeline.generate({ idea })

    // scenes (0), arc (1), draft (2), cliche (3), optimize (4) all get TEMPO, GROOVE & SYLLABLE BUDGET
    for (const i of [0, 1, 2, 3, 4]) {
      expect(calls[i].user).toContain('TEMPO, GROOVE & SYLLABLE BUDGET')
      expect(calls[i].user).toContain('64 BPM')
      expect(calls[i].user).toContain('5–8 syllables/line')
    }
    // cliche (3) and optimize (4) receive flagged overlong lines
    for (const i of [3, 4]) {
      expect(calls[i].user).toContain('OVERLONG LINES FOR TEMPO')
      expect(calls[i].user).toContain('I remember sitting outside')
    }
  })

  it('injects CadenceBudget into Rescue passes and flagged overlong lines into optimize', async () => {
    const wordyRescue = `[Verse 1]
I remember sitting outside wondering if you would ever call me back tonight
Hold on right here in the quiet room tonight`

    const rescueInput: LyricRescueInput = {
      title: 'Hold On',
      lyrics: wordyRescue,
      stylePrompt: 'slow blues soul ballad, half-time, 66 BPM',
      excludeStyles: 'EDM',
      originalIdea: 'Waiting after a hard conversation',
      preserveStructureStrictly: true,
      tightenVerseLength: true,
    }

    const { client, calls } = makeFakeClient((opts, idx) => {
      if (opts.system.includes('lyric diagnostician')) {
        return JSON.stringify({ summary: 'Too wordy for 66 BPM.', keep: [], fix: ['verse 1'] })
      }
      if (idx === 1 || idx === 2) return wordyRescue
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({
          title: 'Hold On',
          lyrics: '[Verse 1]\nHold on right here\nWait for me',
          notes: 'Trimmed.',
        })
      }
      if (opts.system.includes('Style remaster engineer')) {
        return JSON.stringify({ style: 'slow blues soul ballad, 66 BPM', exclude_styles: 'EDM' })
      }
      return wordyRescue
    })

    const pipeline = new LyricPipeline(client)
    await pipeline.rescue({ input: rescueInput })

    // diagnose (0), rewrite (1), cliche (2), optimize (3) all receive CadenceBudget
    for (const i of [0, 1, 2, 3]) {
      expect(calls[i].user).toContain('TEMPO, GROOVE & SYLLABLE BUDGET')
      expect(calls[i].user).toContain('66 BPM')
      expect(calls[i].user).toContain('5–8 syllables/line')
    }
    // cliche (2) and optimize (3) receive flagged overlong lines
    for (const i of [2, 3]) {
      expect(calls[i].user).toContain('OVERLONG LINES FOR TEMPO')
      expect(calls[i].user).toContain('I remember sitting outside')
    }
  })

  it('passes CadenceBudget and overlong warnings into LlmJudge, FieldWand lyrics mode, and refineWholeSong', async () => {
    const wordyLyrics = `[Verse 1]
I remember sitting outside wondering if you would ever call me back tonight`
    const stylePrompt = 'southern soul ballad, 6/8 sway, 64 BPM'

    const { client, calls } = makeFakeClient((opts) => {
      if (opts.system.includes('AI song reviewer')) {
        return JSON.stringify({
          score: 70,
          max_score: 100,
          summary: 'Too wordy for slow tempo.',
          strengths: [],
          fixes: ['Split Verse 1 line into shorter breath phrases'],
        })
      }
      return JSON.stringify({
        reply: 'Trimmed for 64 BPM.',
        lyrics: '[Verse 1]\nSat outside\nHoped you’d call',
      })
    })

    const judge = new LlmJudge(client)
    await judge.judge({
      result: {
        title: 'Wait',
        lyrics: wordyLyrics,
        stylePrompt,
        excludeStyles: 'EDM',
      },
    })
    expect(calls[0].user).toContain('TEMPO, GROOVE & SYLLABLE BUDGET')
    expect(calls[0].user).toContain('64 BPM')
    expect(calls[0].user).toContain('OVERLONG LINES FOR TEMPO')

    const wandPrompt = buildFieldWandUserPrompt({
      field: 'lyrics',
      currentValue: wordyLyrics,
      instruction: 'Trim unnecessary words and tighten line lengths for better Suno pacing.',
      context: { stylePrompt, targetBpm: 64 },
    })
    expect(wandPrompt).toContain('TEMPO, GROOVE & SYLLABLE BUDGET')
    expect(wandPrompt).toContain('64 BPM')
    expect(wandPrompt).toContain('OVERLONG LINES FOR TEMPO')

    const pipeline = new LyricPipeline(client)
    await pipeline.refineWholeSong({
      result: {
        title: 'Wait',
        lyrics: wordyLyrics,
        stylePrompt,
        excludeStyles: 'EDM',
      },
      message: 'Give Verse 1 breathing room',
    })
    expect(calls[1].user).toContain('TEMPO, GROOVE & SYLLABLE BUDGET')
    expect(calls[1].user).toContain('OVERLONG LINES FOR TEMPO')
  })

  it('displays subtle syllable target cues under Target BPM on New and when BPM is detected in Rescue', () => {
    function NewHarness() {
      const [idea, setIdea] = useState<SongIdea>({
        rawIdea: 'A slow soul ballad',
        targetBpm: null,
      })
      return <NewSongIntake idea={idea} onChange={setIdea} onSubmit={() => {}} running={false} />
    }

    const { unmount } = render(<NewHarness />)
    expect(screen.queryByTestId('new-cadence-hint')).not.toBeInTheDocument()

    const bpmInput = screen.getByLabelText('Target BPM (optional)')
    fireEvent.change(bpmInput, { target: { value: '64' } })
    expect(screen.getByTestId('new-cadence-hint')).toHaveTextContent('Slow ballad · ~5–8 syl/line')

    fireEvent.change(bpmInput, { target: { value: '96' } })
    expect(screen.getByTestId('new-cadence-hint')).toHaveTextContent('Mid-tempo · ~7–10 syl/line')
    unmount()

    function RescueHarness() {
      const [idea, setIdea] = useState<SongIdea>({
        rawIdea: '',
        mode: 'rescue',
        rescue: {
          lyrics: '',
          stylePrompt: '',
        },
      })
      return <RescueIntake idea={idea} onChange={setIdea} onSubmit={() => {}} running={false} />
    }

    render(<RescueHarness />)
    expect(screen.queryByTestId('rescue-cadence-hint')).not.toBeInTheDocument()

    const styleInput = screen.getByLabelText('Original Style (optional)')
    fireEvent.change(styleInput, { target: { value: 'gospel blues ballad, 68 bpm' } })
    expect(screen.getByTestId('rescue-cadence-hint')).toHaveTextContent(
      'Slow ballad · ~5–8 syl/line',
    )
  })
})
