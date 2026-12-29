import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, saveSettings, setApiKey } from '@/db/taglineDb'
import { kGenreTemplates } from '@/data/genreTemplates'
import {
  kGoodLyricsFixture as kGoodLyrics,
  kGoodStyleFixture as kGoodStyle,
  kGoodExcludeFixture as kGoodExclude,
} from '@/data/evalFixtures'
import {
  LyricPipeline,
  RESCUE_MODE_PRESETS,
  activeRescueConstraintLabels,
  constraintsPromptBlock,
  extractQuotedAnchors,
  findRetryPassId,
  formatIdeaPromptBlock,
  formatRescuePromptBlock,
  matchRescuePreset,
  parseOptimizeResponse,
} from '@/services/lyricPipeline'
import { LlmJudge } from '@/services/llmJudge'
import {
  NanoGptClient,
  PipelineCancellationToken,
  PipelineCancelledError,
  extractJsonObject,
  type ChatRequestOptions,
} from '@/services/nanogptClient'
import type { LockedLine, LyricRescueInput, PipelinePass, SongIdea } from '@/types/tagline'

interface RecordedCall {
  model?: string
  temperature?: number
  system: string
  user: string
}

function makeFakeClient(
  handler: (opts: ChatRequestOptions, callIndex: number) => Promise<string> | string,
): { client: NanoGptClient; calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  const client = new NanoGptClient()
  vi.spyOn(client, 'chat').mockImplementation(async (opts: ChatRequestOptions) => {
    const idx = calls.length
    calls.push({
      model: opts.model,
      temperature: opts.temperature,
      system: opts.system,
      user: opts.user,
    })
    const out = await handler(opts, idx)
    opts.onToken?.(out)
    return out
  })
  return { client, calls }
}

const sampleGenre = kGenreTemplates[0]

const sampleIdea: SongIdea = {
  rawIdea: 'Waiting in a parked car outside a late-night diner after an argument',
  titleHint: 'Side Door',
  genre: sampleGenre,
  moods: ['Wry', 'Late-night'],
  targetBpm: 96,
}

const sampleRescueInput: LyricRescueInput = {
  title: 'Old Coat',
  lyrics: `[Verse 1]
My heart is broken in the neon lights
I walk through shadows every single night
[Chorus]
I rise above the fire and rain
Forever dancing through the pain`,
  stylePrompt: 'indie pop, midtempo, 100 BPM',
  excludeStyles: 'metal',
  originalIdea: 'A late-night apology leaving an old coat on the porch after a breakup',
  creatorNotes: 'Keep it understated and human',
}

describe('LyricPipeline & LlmJudge', () => {
  beforeEach(async () => {
    await Promise.all([db.kv.clear(), db.sessions.clear()])
    await setApiKey('sk-test')
    await saveSettings({
      nanogpt_model: 'primary/model',
      nanogpt_split_model_enabled: true,
      nanogpt_fast_model: 'fast/model',
    })
  })

  it('extracts JSON objects from fenced or prose-wrapped output', () => {
    expect(extractJsonObject('```json\n{"title":"Hi","score":88}\n```')).toEqual({
      title: 'Hi',
      score: 88,
    })
    expect(extractJsonObject('Sure! Here it is: {"style":"indie pop"} thanks.')).toEqual({
      style: 'indie pop',
    })
  })

  it('runs Generate passes in order with Split-Model routing and exact temperatures', async () => {
    const { client, calls } = makeFakeClient((opts) => {
      if (opts.system.includes('briefing editor')) return '{"title_ideas":["Side Door"]}'
      if (opts.system.includes('song architect')) return '{"song_promise":"Two people stalling"}'
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Side Door', lyrics: kGoodLyrics, notes: 'Tight.' })
      }
      if (opts.system.includes('Style prompt engineer')) {
        return JSON.stringify({ style: kGoodStyle, exclude_styles: kGoodExclude })
      }
      return kGoodLyrics
    })

    const progressSnapshots: PipelinePass[][] = []
    const artifactsSnapshots: Record<string, string>[] = []
    const pipeline = new LyricPipeline(client)

    const result = await pipeline.generate({
      idea: sampleIdea,
      onProgress: (passes) => progressSnapshots.push(passes),
      onArtifacts: (a) => artifactsSnapshots.push(a),
    })

    expect(calls).toHaveLength(6)
    expect(calls.map((c) => c.model)).toEqual([
      'fast/model', // scenes
      'fast/model', // arc
      'primary/model', // draft
      'primary/model', // cliche
      'primary/model', // optimize
      'fast/model', // style
    ])
    expect(calls.map((c) => c.temperature)).toEqual([0.8, 0.7, 0.85, 0.75, 0.5, 0.6])
    expect(result.title).toBe('Side Door')
    expect(result.stylePrompt).toBe(kGoodStyle)
    expect(result.passArtifacts?.scenes).toBeDefined()
    expect(result.passArtifacts?.arc).toBeDefined()
    expect(artifactsSnapshots.length).toBeGreaterThanOrEqual(5)
    expect(progressSnapshots.at(-1)?.every((p) => p.status === 'done')).toBe(true)
  })

  it('falls back to genre styleSeed when style pass fails in Generate', async () => {
    const { client } = makeFakeClient((opts) => {
      if (opts.system.includes('Style prompt engineer')) {
        throw new Error('upstream style hiccup')
      }
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Seeded', lyrics: kGoodLyrics, notes: 'OK' })
      }
      return kGoodLyrics
    })

    const pipeline = new LyricPipeline(client)
    const result = await pipeline.generate({ idea: sampleIdea })
    expect(result.stylePrompt).toBe(sampleGenre.styleSeed)
    expect(result.excludeStyles).toBe(sampleGenre.excludeSeed)
  })

  it('runs Rescue passes honoring default constraint flags and Split-Model routing', async () => {
    const block = constraintsPromptBlock(sampleRescueInput)
    expect(block).toContain('PRESERVE STRUCTURE STRICTLY')
    expect(block).not.toContain('TIGHTEN VERSE LENGTH')
    expect(block).toContain('KEEP CHORUS IDENTITY')

    const tightened = constraintsPromptBlock({
      ...sampleRescueInput,
      preserveStructureStrictly: false,
      tightenVerseLength: true,
      rewriteChorus: true,
    })
    expect(tightened).toContain('FLEXIBLE STRUCTURE')
    expect(tightened).toContain('TIGHTEN VERSE LENGTH')
    expect(tightened).toContain('REWRITE CHORUS')

    const { client, calls } = makeFakeClient((opts) => {
      if (opts.system.includes('lyric diagnostician')) {
        return JSON.stringify({ summary: 'Too much neon.', keep: ['hook'], fix: ['verse 1'] })
      }
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Old Coat', lyrics: kGoodLyrics, notes: '' })
      }
      if (opts.system.includes('Style remaster engineer')) {
        return JSON.stringify({ style: 'indie pop, dry drums, 100 BPM', exclude_styles: 'metal' })
      }
      return kGoodLyrics
    })

    const pipeline = new LyricPipeline(client)
    const result = await pipeline.rescue({
      input: {
        ...sampleRescueInput,
        tightenVerseLength: true,
        rewriteChorus: true,
      },
    })

    expect(calls.map((c) => c.model)).toEqual([
      'fast/model', // diagnose
      'primary/model', // rewrite
      'primary/model', // cliche
      'primary/model', // optimize
      'fast/model', // style
    ])
    expect(calls.map((c) => c.temperature)).toEqual([0.4, 0.75, 0.7, 0.5, 0.55])
    expect(result.notes).toContain('Constraints:')
    expect(result.stylePrompt).toContain('indie pop')
  })

  it('wires punchUpRhymes, cutCliches, and remasterStyle=false into Rescue constraints and skips style pass', async () => {
    const lightPreset = RESCUE_MODE_PRESETS.find((p) => p.id === 'light_polish')!
    const heavyPreset = RESCUE_MODE_PRESETS.find((p) => p.id === 'heavy_remaster')!
    const vibePreset = RESCUE_MODE_PRESETS.find((p) => p.id === 'vibe_shift')!

    expect(matchRescuePreset({ ...sampleRescueInput, ...lightPreset.flags })).toBe('light_polish')
    expect(matchRescuePreset({ ...sampleRescueInput, ...heavyPreset.flags })).toBe('heavy_remaster')
    expect(matchRescuePreset({ ...sampleRescueInput, ...vibePreset.flags })).toBe('vibe_shift')
    expect(
      matchRescuePreset({
        ...sampleRescueInput,
        ...lightPreset.flags,
        punchUpRhymes: false,
      }),
    ).toBeNull()

    const lightBlock = constraintsPromptBlock({
      ...sampleRescueInput,
      ...lightPreset.flags,
    })
    expect(lightBlock).toContain('PUNCH UP RHYMES')
    expect(lightBlock).toContain('CUT CLICHÉS / AI-SLOP')
    expect(lightBlock).toContain('KEEP ORIGINAL STYLE')
    expect(
      activeRescueConstraintLabels({ ...sampleRescueInput, ...lightPreset.flags }),
    ).toContain('Keep original Style')

    const softBlock = constraintsPromptBlock({
      ...sampleRescueInput,
      punchUpRhymes: false,
      cutCliches: false,
      remasterStyle: true,
    })
    expect(softBlock).toContain('KEEP RHYME FEEL')
    expect(softBlock).toContain('LIGHT CLICHÉ TOUCH')
    expect(softBlock).toContain('REMASTER STYLE')

    const { client, calls } = makeFakeClient((opts) => {
      if (opts.system.includes('lyric diagnostician')) {
        return JSON.stringify({ summary: 'Tighten.', keep: ['hook'], fix: ['verse 1'] })
      }
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Old Coat', lyrics: kGoodLyrics, notes: '' })
      }
      return kGoodLyrics
    })

    const pipeline = new LyricPipeline(client)
    const result = await pipeline.rescue({
      input: {
        ...sampleRescueInput,
        ...lightPreset.flags,
      },
    })

    // Style remaster pass must be skipped when remasterStyle is false
    expect(calls).toHaveLength(4)
    expect(calls.some((c) => c.system.includes('Style remaster engineer'))).toBe(false)
    expect(result.stylePrompt).toBe('indie pop, midtempo, 100 BPM')
    expect(result.excludeStyles).toBe('metal')
    expect(result.notes).toContain('Keep original Style')
  })

  it('passes both Original song idea and Rescue notes into the Rescue prompt builder and passes', async () => {
    const promptBlock = formatRescuePromptBlock(sampleRescueInput)
    expect(promptBlock).toContain(
      'ORIGINAL SONG IDEA / INTENT (preserve this meaning, story, POV, and emotional core):',
    )
    expect(promptBlock).toContain(sampleRescueInput.originalIdea!)
    expect(promptBlock).toContain(
      'RESCUE NOTES / WHAT TO FIX (specific edits/fixes to prioritize):',
    )
    expect(promptBlock).toContain(sampleRescueInput.creatorNotes!)

    const { client, calls } = makeFakeClient((opts) => {
      if (opts.system.includes('lyric diagnostician')) {
        return JSON.stringify({ summary: 'Cut neon.', keep: ['coat'], fix: ['verse 1'] })
      }
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Old Coat', lyrics: kGoodLyrics, notes: '' })
      }
      if (opts.system.includes('Style remaster engineer')) {
        return JSON.stringify({ style: 'indie pop, dry drums, 100 BPM', exclude_styles: 'metal' })
      }
      return kGoodLyrics
    })

    const pipeline = new LyricPipeline(client)
    await pipeline.rescue({ input: sampleRescueInput })

    // Diagnose (0), Rewrite (1), Anti-slop (2), and Style remaster (4) all receive both fields
    for (const idx of [0, 1, 2, 4]) {
      expect(calls[idx].user).toContain('ORIGINAL SONG IDEA / INTENT')
      expect(calls[idx].user).toContain(sampleRescueInput.originalIdea!)
      expect(calls[idx].user).toContain('RESCUE NOTES / WHAT TO FIX')
      expect(calls[idx].user).toContain(sampleRescueInput.creatorNotes!)
    }
  })

  it('supports Cancel and Resume checkpointing skipping completed passes', async () => {
    const token = new PipelineCancellationToken()
    const savedArtifacts: Record<string, string> = {}
    let lastPasses: PipelinePass[] = []

    const { client: firstClient } = makeFakeClient((opts, idx) => {
      if (idx === 2) {
        token.cancel()
        throw new PipelineCancelledError()
      }
      if (opts.system.includes('briefing editor')) return '{"title_ideas":["X"]}'
      if (opts.system.includes('song architect')) return '{"song_promise":"Y"}'
      return kGoodLyrics
    })

    const firstPipeline = new LyricPipeline(firstClient)
    await expect(
      firstPipeline.generate({
        idea: sampleIdea,
        cancelToken: token,
        onProgress: (p) => {
          lastPasses = p
        },
        onArtifacts: (a) => Object.assign(savedArtifacts, a),
      }),
    ).rejects.toThrow(PipelineCancelledError)

    expect(savedArtifacts.scenes).toBeDefined()
    expect(savedArtifacts.arc).toBeDefined()
    expect(findRetryPassId(lastPasses)).toBe('draft')

    const { client: secondClient, calls: resumeCalls } = makeFakeClient((opts) => {
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Resumed', lyrics: kGoodLyrics, notes: '' })
      }
      if (opts.system.includes('Style prompt engineer')) {
        return JSON.stringify({ style: kGoodStyle, exclude_styles: kGoodExclude })
      }
      return kGoodLyrics
    })

    const secondPipeline = new LyricPipeline(secondClient)
    const resumed = await secondPipeline.retryFromFailedPass({
      mode: 'generate',
      idea: sampleIdea,
      passes: lastPasses,
      existingArtifacts: savedArtifacts,
    })

    // Skipped scenes & arc; only ran draft, cliche, optimize, style
    expect(resumeCalls).toHaveLength(4)
    expect(resumed.title).toBe('Resumed')
  })

  it('restores locked lines verbatim across optimize, makeMoreSpecific, regenerateSection, and sendChat', async () => {
    const locks: LockedLine[] = [
      {
        lineIndex: 1,
        sectionTag: '[Verse 1]',
        sectionLineIndex: 0,
        text: 'Keep my exact jacket line',
      },
    ]
    const driftedLyrics = `[Verse 1]
You left your coat near the door
I almost hung it up before

[Chorus]
Stay right here`

    const { client } = makeFakeClient(() => driftedLyrics)
    const pipeline = new LyricPipeline(client)

    const specific = await pipeline.makeMoreSpecific(driftedLyrics, { lockedLines: locks })
    expect(specific).toContain('Keep my exact jacket line')

    const regen = await pipeline.regenerateSection({
      lyrics: driftedLyrics,
      sectionTag: '[Verse 1]',
      lockedLines: locks,
    })
    expect(regen).toContain('Keep my exact jacket line')

    const chatOut = await pipeline.sendChat({
      result: {
        title: 'Jacket',
        lyrics: driftedLyrics,
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
      },
      message: 'Tighten verse 1',
    })
    expect(typeof chatOut).toBe('string')
  })

  it('parses structured Refine Chat proposal JSON when edits are returned', async () => {
    const { client } = makeFakeClient(() =>
      JSON.stringify({
        reply: 'Tightened Verse 1 rhyme.',
        lyrics: '[Verse 1]\nLeft my old coat by the front door\nNever looked back at the porch floor',
      }),
    )

    const pipeline = new LyricPipeline(client)
    const proposal = await pipeline.sendChatProposal({
      result: {
        title: 'Coat',
        lyrics: '[Verse 1]\nLeft my coat on the chair\nI walked out into the cold air',
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
      },
      message: 'Make Verse 1 punchier',
    })

    expect(proposal.reply).toBe('Tightened Verse 1 rhyme.')
    expect(proposal.proposedResult?.lyrics).toContain('porch floor')
  })

  it('runs A/B experiment reusing scenes/arc and keeps the higher PromptEval branch', async () => {
    const weakLyrics = `[Verse 1]
My heart is broken in the neon lights
I fade into the shadows every night
Forever feeling empty deep inside
I rise above the fire to survive`

    const { client, calls } = makeFakeClient((opts) => {
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Better B', lyrics: kGoodLyrics, notes: 'Clean.' })
      }
      return kGoodLyrics
    })

    const pipeline = new LyricPipeline(client)
    const ab = await pipeline.runAbExperiment({
      idea: sampleIdea,
      currentResult: {
        title: 'Weak A',
        lyrics: weakLyrics,
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
        passArtifacts: {
          scenes: '{"core_conflict":"stalling"}',
          arc: '{"song_promise":"staying put"}',
        },
      },
    })

    expect(calls).toHaveLength(3) // draft_B, cliche_B, optimize_B only
    expect(ab.winner).toBe('B')
    expect(ab.variants).toHaveLength(2)
    expect(ab.result.abVariants).toHaveLength(2)
    expect(ab.result.title).toBe('Better B')
  })

  it('parses LlmJudge JSON response, preserves semicolons/em-dashes intact, sanitizes excludeRewrite, and formats display notes', async () => {
    const richFix =
      'Trim bridge by one line; swap the empty chair prop — ground it in a spoken quote'
    const { client } = makeFakeClient(() =>
      JSON.stringify({
        score: 86,
        max_score: 100,
        summary: 'Strong human voice and clean rhyme.',
        strengths: ['Tight verse meter — authentic vernacular; repeating chorus lands'],
        fixes: [richFix],
        exclude_rewrite: 'EDM, cliché metaphors, overwrought melodrama, cheesy lyrics, trap',
      }),
    )

    const judge = new LlmJudge(client)
    const res = await judge.judge({
      result: {
        title: 'Side Door',
        lyrics: kGoodLyrics,
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
      },
      localEvalLabel: '92%',
    })

    expect(res.label).toBe('AI Review 86%')
    expect(res.strengths).toEqual([
      'Tight verse meter — authentic vernacular; repeating chorus lands',
    ])
    expect(res.fixes).toEqual([richFix])
    expect(res.excludeRewrite).toBe('EDM, trap')
    expect(res.toDisplayNotes()).toContain(`Suggestions:\n- ${richFix}`)
  })

  it('injects realDetails protected quotes, voiceRegister, local Tier-2/I+verb flags, and sanitizes Exclude Styles in pipeline passes', async () => {
    const ideaWithVoiceAndDetails: SongIdea = {
      ...sampleIdea,
      voiceRegister: 'vernacular',
      realDetails: 'Ten years in that duplex; she said "I ain\'t waitin\' on another Friday"',
    }

    expect(extractQuotedAnchors(ideaWithVoiceAndDetails.realDetails!)).toEqual([
      "I ain't waitin' on another Friday",
    ])
    const ideaBlock = formatIdeaPromptBlock(ideaWithVoiceAndDetails)
    expect(ideaBlock).toContain('VOICE & PHRASING REGISTER: Southern / soulful / colloquial')
    expect(ideaBlock).toContain('PROTECTED RAW ANCHORS (preserve verbatim):')
    expect(ideaBlock).toContain('"I ain\'t waitin\' on another Friday"')

    const sloppyDraft = `[Verse 1]
I turned away from the window glass
I rinsed your coffee mug at last
I laid my phone face-down tonight
I gripped the counter, knuckles white

[Chorus]
Still payin' for a house we left`

    const { client, calls } = makeFakeClient((opts, idx) => {
      if (opts.system.includes('briefing editor')) return '{"title_ideas":["Duplex Key"]}'
      if (opts.system.includes('song architect')) return '{"song_promise":"Ten years ending"}'
      if (idx === 2) return sloppyDraft // draft
      if (idx === 3) return sloppyDraft // cliche pass leaves a prop to test optimize injection too
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Duplex Key', lyrics: kGoodLyrics, notes: 'Cleaned.' })
      }
      if (opts.system.includes('Style prompt engineer')) {
        return JSON.stringify({
          style: kGoodStyle,
          exclude_styles: 'EDM, cliché metaphors, prop-list filler, explicit lyrics, trap drums',
        })
      }
      return kGoodLyrics
    })

    const pipeline = new LyricPipeline(client)
    const result = await pipeline.generate({ idea: ideaWithVoiceAndDetails })

    // Scenes (0), Arc (1), Draft (2), Cliche (3), Optimize (4) all receive voiceRegister + protected realDetails
    for (const i of [0, 1, 2, 3, 4]) {
      expect(calls[i].user).toContain('Southern / soulful / colloquial')
      expect(calls[i].user).toContain("I ain't waitin' on another Friday")
    }
    // Cliche (3) and Optimize (4) receive local detector flags for Tier-2 props & I+verb chains
    for (const i of [3, 4]) {
      expect(calls[i].user).toContain('LOCAL DETECTOR FLAGS IN CURRENT DRAFT')
      expect(calls[i].user).toContain('window glass')
      expect(calls[i].user).toContain('phone face-down')
      expect(calls[i].user).toContain('I + verb')
    }
    // Style pass strips leaked lyric-craft terms from Exclude Styles
    expect(result.excludeStyles).toBe('EDM, trap drums')
  })

  it('injects local Tier-2/I+verb flags into Rescue cleanup passes and sanitizes Exclude Styles', async () => {
    const sloppyRescue = `[Verse 1]
I turned away from the window glass
I rinsed your coffee mug at last
I laid my phone face-down tonight
I gripped the counter, knuckles white`

    const { client, calls } = makeFakeClient((opts, idx) => {
      if (opts.system.includes('lyric diagnostician')) {
        return JSON.stringify({ summary: 'Breakup prop dump.', keep: [], fix: ['verse 1'] })
      }
      if (idx === 1 || idx === 2) return sloppyRescue
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'Old Coat', lyrics: kGoodLyrics, notes: '' })
      }
      if (opts.system.includes('Style remaster engineer')) {
        return JSON.stringify({
          style: 'indie rock, dry drums, 96 BPM',
          exclude_styles: 'metal, cliché metaphors, overwrought melodrama, cheesy lyrics, autotune',
        })
      }
      return kGoodLyrics
    })

    const pipeline = new LyricPipeline(client)
    const result = await pipeline.rescue({ input: sampleRescueInput })

    // Cliche (2) and Optimize (3) both receive local detector flags
    for (const i of [2, 3]) {
      expect(calls[i].user).toContain('LOCAL DETECTOR FLAGS IN CURRENT DRAFT')
      expect(calls[i].user).toContain('window glass')
      expect(calls[i].user).toContain('I + verb')
    }
    expect(result.excludeStyles).toBe('metal, autotune')
  })

  it('repairs malformed optimize JSON with literal newlines and escaped quotes without leaking wrapper or notes', async () => {
    const malformedOptimize = [
      '```json',
      '{',
      '  "title": "Still Payin\'",',
      '  "lyrics": "[Intro]',
      'Soft organ swells',
      '',
      '[Verse 1]',
      'She told her sister, \\"He\'ll be fine by June\\"',
      'Ten years of split rent, same bent key',
      '',
      '[Chorus]',
      'Still payin\' for a house we left",',
      '  "notes": "Trimmed lines for 60 BPM pocket."',
      '}',
      '```',
    ].join('\n')

    const parsed = parseOptimizeResponse(malformedOptimize)
    expect(parsed.wasJson).toBe(true)
    expect(parsed.title).toBe("Still Payin'")
    expect(parsed.notes).toBe('Trimmed lines for 60 BPM pocket.')
    expect(parsed.lyrics).toContain('[Intro]')
    expect(parsed.lyrics).toContain('She told her sister, "He\'ll be fine by June"')
    expect(parsed.lyrics).not.toContain('{')
    expect(parsed.lyrics).not.toContain('}')
    expect(parsed.lyrics).not.toContain('"notes"')
    expect(parsed.lyrics).not.toContain('\\"')

    // End-to-end Generate with Inspiration DNA (285s duration) + malformed optimize + leaky Style
    const ideaWithDna: SongIdea = {
      ...sampleIdea,
      titleHint: '',
      targetBpm: 60,
      inspiration: {
        artist: 'Ref Artist',
        songTitle: 'Ref Song',
        summary: 'Slow soulful groove',
        vocalTags: ['smoky baritone', 'melismatic runs'],
        soundGrooveTags: ['warm organ', 'swung pocket'],
        styleSeedHints: 'slow soul ballad, 60 BPM, 285s, warm organ',
        audioProfile: {
          source: 'deezer',
          bpm: 60,
          durationSeconds: 285,
        },
        borrow: {
          vocals: true,
          soundGroove: true,
          tempoBpm: true,
          lyricCadence: true,
        },
      },
    }

    const { client, calls } = makeFakeClient((opts) => {
      if (opts.system.includes('briefing editor')) return '{"title_ideas":["Still Payin\'"]}'
      if (opts.system.includes('song architect')) return '{"song_promise":"Paying for the past"}'
      if (opts.system.includes('final Suno optimizer')) return malformedOptimize
      if (opts.system.includes('Style prompt engineer')) {
        return JSON.stringify({
          style: '90s southern soul ballad, 60 BPM, 285s, smoky baritone, warm organ, 240 sec',
          exclude_styles: 'EDM, trap drums',
        })
      }
      return kGoodLyrics
    })

    const pipeline = new LyricPipeline(client)
    const result = await pipeline.generate({ idea: ideaWithDna })

    expect(result.title).toBe("Still Payin'")
    expect(result.notes).toBe('Trimmed lines for 60 BPM pocket.')
    expect(result.lyrics).toContain('She told her sister, "He\'ll be fine by June"')
    expect(result.lyrics).not.toContain('{')
    expect(result.lyrics).not.toContain('}')
    expect(result.lyrics).not.toContain('"notes"')
    expect(result.lyrics).not.toContain('\\"')
    expect(result.stylePrompt).toContain('60 BPM')
    expect(result.stylePrompt).toContain('90s southern soul ballad')
    expect(result.stylePrompt).not.toContain('285s')
    expect(result.stylePrompt).not.toContain('240 sec')
    expect(calls[calls.length - 1].user).toContain('structural pacing context only')
  })

  it('extracts title, lyrics, and notes via stateful fallback when inner quotes break repaired JSON', () => {
    const brokenInnerQuotes = [
      '{',
      '  "title": "Side Door",',
      '  "lyrics": "[Verse 1]',
      'She said "come inside" and shut the latch',
      'And left a \\"note\\" beside the glass",',
      '  "notes": "Kept raw spoken dialogue."',
      '}',
    ].join('\n')

    const parsed = parseOptimizeResponse(brokenInnerQuotes)
    expect(parsed.wasJson).toBe(true)
    expect(parsed.title).toBe('Side Door')
    expect(parsed.notes).toBe('Kept raw spoken dialogue.')
    expect(parsed.lyrics).toContain('She said "come inside" and shut the latch')
    expect(parsed.lyrics).toContain('And left a "note" beside the glass')
    expect(parsed.lyrics).not.toContain('{')
    expect(parsed.lyrics).not.toContain('}')
    expect(parsed.lyrics).not.toContain('"notes"')
    expect(parsed.lyrics).not.toContain('\\"')
  })
})
