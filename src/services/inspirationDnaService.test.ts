import { describe, expect, it, vi } from 'vitest'
import { DeezerClient } from '@/services/deezerClient'
import { GeniusClient, scrubGeniusLyrics } from '@/services/geniusClient'
import {
  InspirationDnaService,
  buildDnaVibeSeed,
  computeInspirationFingerprint,
  sanitizeNameFreeTags,
} from '@/services/inspirationDnaService'
import { SystemPrompts } from '@/prompts/systemPrompts'
import { LyricPipeline, formatIdeaPromptBlock } from '@/services/lyricPipeline'
import { MusicBrainzClient } from '@/services/musicbrainzClient'
import { NanoGptClient, type ChatRequestOptions } from '@/services/nanogptClient'
import {
  kGoodExcludeFixture,
  kGoodLyricsFixture,
  kGoodStyleFixture,
} from '@/data/evalFixtures'

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Inspiration DNA clients & service', () => {
  it('MusicBrainzClient sorts tags by count, caps at 8, and rejects wrong artists', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        artists: [
          {
            name: 'Phoebe Bridgers',
            type: 'Person',
            country: 'US',
            tags: [
              { name: 'sad', count: 2 },
              { name: 'indie folk', count: 15 },
              { name: 'indie rock', count: 12 },
              { name: 't1', count: 1 },
              { name: 't2', count: 3 },
              { name: 't3', count: 4 },
              { name: 't4', count: 5 },
              { name: 't5', count: 6 },
              { name: 't6', count: 7 },
              { name: 't7', count: 8 },
            ],
          },
        ],
      }),
    ) as unknown as typeof fetch

    const client = new MusicBrainzClient({ fetchImpl })
    const hit = await client.lookupArtist('Phoebe Bridgers')
    expect(hit.name).toBe('Phoebe Bridgers')
    expect(hit.tags).toHaveLength(8)
    expect(hit.tags[0]).toBe('indie folk')
    expect(hit.tags[1]).toBe('indie rock')

    // Clearly wrong artist rejected (Lucene near-miss)
    const miss = await client.lookupArtist('Completely Different Band')
    expect(miss.name).toBe('')
    expect(miss.tags).toHaveLength(0)
  })

  it('DeezerClient enforces strict TrackMatch, rejects junk covers/wrong songs, and prefers BPM', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/dna/deezer?q=')) {
        return jsonResponse({
          data: [
            {
              id: 101,
              title: 'Motion Sickness (Karaoke Version)',
              artist: { name: 'Karaoke Masters' },
            },
            {
              id: 102,
              title: 'Fortunate',
              artist: { name: 'Phoebe Bridgers' },
            },
            {
              id: 103,
              title: 'Motion Sickness',
              artist: { name: 'Phoebe Bridgers' },
              album: { title: 'Stranger in the Alps' },
            },
          ],
        })
      }
      if (url.includes('id=103')) {
        return jsonResponse({
          id: 103,
          title: 'Motion Sickness',
          artist: { name: 'Phoebe Bridgers' },
          album: { title: 'Stranger in the Alps' },
          bpm: 108,
          duration: 229,
          gain: -7.4,
          rank: 500000,
          link: 'https://www.deezer.com/track/103',
        })
      }
      return jsonResponse({}, 404)
    }) as unknown as typeof fetch

    const client = new DeezerClient({ fetchImpl })

    // No song title → never attaches artist-only catalog guess
    const noSong = await client.lookupTrack({ artist: 'Phoebe Bridgers', song: '' })
    expect(noSong.id).toBe('')

    // Wrong song / substring trap → rejected
    const trap = await client.lookupTrack({ artist: 'Phoebe Bridgers', song: 'Unfortunate' })
    expect(trap.id).toBe('')

    // Exact match → returns measured BPM, duration, gain
    const match = await client.lookupTrack({
      artist: 'Phoebe Bridgers',
      song: 'Motion Sickness',
    })
    expect(match.id).toBe('103')
    expect(match.bpm).toBe(108)
    expect(match.durationSec).toBe(229)
    expect(match.gainDb).toBe(-7.4)
  })

  it('GeniusClient handles skipped responses, rejects wrong tracks, and scrubs lyrics chrome', async () => {
    const skippedFetch = vi.fn(async () =>
      jsonResponse({ skipped: true, reason: 'GENIUS_API_TOKEN not configured' }),
    ) as unknown as typeof fetch

    const skippedClient = new GeniusClient({ fetchImpl: skippedFetch })
    const skipped = await skippedClient.lookupSong({
      artist: 'Phoebe Bridgers',
      song: 'Motion Sickness',
    })
    expect(skipped.skipped).toBe(true)
    expect(skipped.title).toBe('')

    const badMatchFetch = vi.fn(async () =>
      jsonResponse({
        response: {
          hits: [
            {
              type: 'song',
              result: {
                title: 'Completely Wrong Song',
                full_title: 'Completely Wrong Song by Someone Else',
                url: 'https://genius.com/wrong',
                primary_artist: { name: 'Someone Else' },
              },
            },
          ],
        },
      }),
    ) as unknown as typeof fetch

    const badClient = new GeniusClient({ fetchImpl: badMatchFetch })
    const miss = await badClient.lookupSong({
      artist: 'Phoebe Bridgers',
      song: 'Motion Sickness',
    })
    expect(miss.title).toBe('')
    expect(miss.url).toBe('')

    const scrubbed = scrubGeniusLyrics(
      `12 ContributorsSong Lyrics\n[Verse 1]\nLine one\nYou might also like\nPromo junk\n[Chorus]\nHook line\nEmbed`,
    )
    expect(scrubbed).not.toContain('Contributors')
    expect(scrubbed).not.toContain('You might also like')
    expect(scrubbed).not.toContain('Embed')
    expect(scrubbed).toContain('[Verse 1]\nLine one')
    expect(scrubbed).toContain('[Chorus]\nHook line')
  })

  it('InspirationDnaService handles partial failures and keeps Genius lyrics strictly ephemeral', async () => {
    const secretEphemeralLine = 'EPHEMERAL_GENIUS_LINE_MUST_NOT_PERSIST_98765'

    const mb = {
      lookupArtist: vi.fn(async () => {
        throw new Error('MusicBrainz temporarily down')
      }),
    } as unknown as MusicBrainzClient

    const deezer = {
      lookupTrack: vi.fn(async () => ({
        id: '103',
        title: 'Motion Sickness',
        artistName: 'Phoebe Bridgers',
        albumTitle: 'Stranger in the Alps',
        bpm: 108,
        durationSec: 229,
        gainDb: -7.4,
        rank: 500000,
        link: 'https://www.deezer.com/track/103',
      })),
    } as unknown as DeezerClient

    const genius = {
      lookupSong: vi.fn(async () => ({
        title: 'Motion Sickness',
        fullTitle: 'Motion Sickness by Phoebe Bridgers',
        artistName: 'Phoebe Bridgers',
        url: 'https://genius.com/Phoebe-bridgers-motion-sickness-lyrics',
        lyrics: `[Verse 1]\n${secretEphemeralLine}`,
      })),
    } as unknown as GeniusClient

    const llm = new NanoGptClient()
    let capturedUserPrompt = ''
    vi.spyOn(llm, 'chat').mockImplementation(async (opts: ChatRequestOptions) => {
      capturedUserPrompt = opts.user
      return JSON.stringify({
        summary: 'Dry confessional indie rock with steady mid-tempo drive.',
        sonic_palette: ['muted electric guitar', 'dry kick and snare'],
        lyric_craft: ['understated conversational phrasing'],
        thematic_territory: ['lingering resentment'],
        vocal_character: 'close-mic conversational alto',
        production_hints: 'warm tape saturation, minimal reverb',
        style_seed_hints: '108 BPM, dry indie rock drums',
        avoid_copying: ['direct phrasing or melodic contour'],
      })
    })

    const service = new InspirationDnaService(llm, {
      musicBrainz: mb,
      deezer,
      genius,
    })

    const dna = await service.extract({
      artist: 'Phoebe Bridgers',
      song: 'Motion Sickness',
      lyricsExcerpt: '',
    })

    // Genius lyrics were available for in-memory analysis...
    expect(capturedUserPrompt).toContain(secretEphemeralLine)
    expect(capturedUserPrompt).toContain('BPM: 108')
    expect(capturedUserPrompt).toContain('Duration: 229s')
    expect(capturedUserPrompt).toContain('Gain: -7.40 dB')

    // ...but NEVER persisted anywhere on the returned DNA object or fingerprint!
    expect(JSON.stringify(dna)).not.toContain(secretEphemeralLine)
    expect(dna.sourceFingerprint).toBe(
      computeInspirationFingerprint({
        artist: 'Phoebe Bridgers',
        song: 'Motion Sickness',
        lyricsExcerpt: '',
      }),
    )
    // Partial enrichment still succeeded despite MusicBrainz throwing
    expect(dna.sources).toEqual(['genius', 'deezer'])
    expect(dna.audioProfile?.bpm).toBe(108)
    expect(dna.audioProfile?.durationSeconds).toBe(229)
    expect(dna.audioProfile?.gain).toBe(-7.4)
  })

  it('feeds measured Deezer audio and abstract DNA into LyricPipeline generation without leaking Genius lyrics', async () => {
    const secretLine = 'EPHEMERAL_PIPELINE_GENIUS_SECRET_54321'
    const mockDnaService = {
      enrich: vi.fn(async () => ({
        mbHint: { name: 'Test Artist', type: 'Band', country: 'US', tags: ['indie rock'] },
        geniusHint: {
          title: 'Reference Track',
          fullTitle: 'Reference Track by Test Artist',
          artistName: 'Test Artist',
          url: 'https://genius.com/test',
          lyrics: secretLine,
        },
        deezerHint: {
          id: '42',
          title: 'Reference Track',
          artistName: 'Test Artist',
          albumTitle: 'Night Album',
          bpm: 112,
          durationSec: 205,
          gainDb: -8.1,
          rank: 100,
          link: '',
        },
        audioProfile: {
          source: 'deezer',
          trackTitle: 'Reference Track',
          trackArtist: 'Test Artist',
          albumTitle: 'Night Album',
          bpm: 112,
          durationSeconds: 205,
          gain: -8.1,
        },
        sources: ['musicbrainz', 'genius', 'deezer'],
      })),
    } as unknown as InspirationDnaService

    const llm = new NanoGptClient()
    const seenUsers: string[] = []
    vi.spyOn(llm, 'chat').mockImplementation(async (opts: ChatRequestOptions) => {
      seenUsers.push(opts.user)
      if (opts.system.includes('abstract songwriting')) {
        return JSON.stringify({
          summary: 'Tight indie rock pulse.',
          style_seed_hints: 'dry snare, 112 BPM',
        })
      }
      if (opts.system.includes('final Suno optimizer')) {
        return JSON.stringify({ title: 'New Song', lyrics: kGoodLyricsFixture, notes: '' })
      }
      if (opts.system.includes('Style prompt engineer')) {
        return JSON.stringify({ style: kGoodStyleFixture, exclude_styles: kGoodExcludeFixture })
      }
      return kGoodLyricsFixture
    })

    const pipeline = new LyricPipeline(llm, { dnaService: mockDnaService })
    const result = await pipeline.generate({
      idea: {
        rawIdea: 'Driving home after a long shift',
        inspiration: {
          artist: 'Test Artist',
          songTitle: 'Reference Track',
        },
      },
      primaryModel: 'primary/model',
      fastModel: 'fast/model',
    })

    // Measured BPM & audio profile reached downstream passes
    expect(seenUsers[0]).toContain('BPM: 112')
    expect(seenUsers[0]).toContain(secretLine)
    expect(seenUsers.at(-1)).toContain('112 BPM')

    // Ephemeral Genius lyrics never leaked into artifacts or final outputs
    expect(JSON.stringify(result)).not.toContain(secretLine)

    const formatted = formatIdeaPromptBlock({
      rawIdea: 'Test',
      inspiration: {
        artist: 'Test Artist',
        songTitle: 'Reference Track',
        audioProfile: { bpm: 112, durationSeconds: 205, gain: -8.1, source: 'deezer' },
      },
    })
    expect(formatted).toContain('BPM: 112')
    expect(formatted).toContain('Duration: 205s')
    expect(formatted).toContain('Gain: -8.10 dB')
    // Raw artist/song names never leak into downstream prompt blocks
    expect(formatted).not.toContain('Test Artist')
    expect(formatted).not.toContain('Reference Track')
  })

  it('extracts name-free Vocal, Sound & Groove, and Cadence layers and sanitizes leaked artist names', async () => {
    const mb = { lookupArtist: vi.fn(async () => ({ name: 'The Weeknd', type: 'Person', country: 'CA', tags: ['r&b'] })) } as unknown as MusicBrainzClient
    const deezer = {
      lookupTrack: vi.fn(async () => ({
        id: '1',
        title: 'Wicked Games',
        artistName: 'The Weeknd',
        albumTitle: 'Trilogy',
        bpm: 114,
        durationSec: 325,
        gainDb: -7,
        rank: 99,
        link: '',
      })),
    } as unknown as DeezerClient
    const genius = {
      lookupSong: vi.fn(async () => ({
        title: '',
        fullTitle: '',
        artistName: '',
        url: '',
        lyrics: '',
        skipped: true,
      })),
    } as unknown as GeniusClient

    const llm = new NanoGptClient()
    vi.spyOn(llm, 'chat').mockResolvedValue(
      JSON.stringify({
        summary: 'Nocturnal, airy R&B slow-burn with wide hall reverb.',
        vocal_tags: [
          'lyric tenor',
          'falsetto',
          'sounds like The Weeknd',
          'airy/breathy',
        ],
        sound_groove_tags: [
          'half-time trap bounce',
          'lush 90s hall reverb',
          'Wicked Games vibe',
          'warm analog tape',
        ],
        cadence_notes: ['Short punchy couplets — should be cleared when no excerpt'],
        style_seed_hints: 'dark R&B, The Weeknd style, half-time bounce, warm analog tape',
        vocal_character: 'breathy tenor, sounds like The Weeknd',
      }),
    )

    const svc = new InspirationDnaService(llm, { musicBrainz: mb, deezer, genius })
    const dna = await svc.extract({
      artist: 'The Weeknd',
      song: 'Wicked Games',
      lyricsExcerpt: '',
    })

    expect(dna.vocalTags).toEqual(['lyric tenor', 'falsetto', 'airy/breathy'])
    expect(dna.soundGrooveTags).toEqual([
      'half-time trap bounce',
      'lush 90s hall reverb',
      'warm analog tape',
    ])
    // No lyric excerpt provided → cadenceNotes forced empty
    expect(dna.cadenceNotes).toEqual([])
    expect(dna.borrow).toEqual({
      vocals: true,
      soundGroove: true,
      tempoBpm: true,
      lyricCadence: true,
    })

    // Hard guardrail check across vibe seed and style hints
    expect(dna.styleSeedHints?.toLowerCase()).not.toContain('weeknd')
    expect(buildDnaVibeSeed(dna).toLowerCase()).not.toContain('weeknd')
    expect(
      sanitizeNameFreeTags(['close-mic', 'in the style of Sade', 'smoky'], ['Sade']),
    ).toEqual(['close-mic', 'smoky'])

    // Artist-safe Style wand prompt enforces name-free translation
    const styleWandSys = SystemPrompts.fieldWandSystem('style')
    expect(styleWandSys).toMatch(/NEVER output any artist name/i)
    expect(styleWandSys).toMatch(/sounds like/i)
  })

  it('filters DNA layers passed into formatIdeaPromptBlock based on Borrow What? toggles', () => {
    const baseDna = {
      artist: 'Reference Artist',
      songTitle: 'Reference Song',
      vocalTags: ['baritone', 'dry close-mic'],
      soundGrooveTags: ['swung groove', 'warm analog tape'],
      cadenceNotes: ['Tight 8-syllable conversational couplets'],
      styleSeedHints: 'swung groove, warm analog tape',
      audioProfile: { bpm: 92, durationSeconds: 210, source: 'deezer' },
    }

    const vocalsOnly = formatIdeaPromptBlock({
      rawIdea: 'A totally different synth-pop idea',
      inspiration: {
        ...baseDna,
        borrow: {
          vocals: true,
          soundGroove: false,
          tempoBpm: false,
          lyricCadence: false,
        },
      },
    })
    expect(vocalsOnly).toContain('baritone, dry close-mic')
    expect(vocalsOnly).not.toContain('swung groove')
    expect(vocalsOnly).not.toContain('92')
    expect(vocalsOnly).not.toContain('Tight 8-syllable')
    expect(vocalsOnly).not.toContain('Reference Artist')

    const grooveAndBpm = formatIdeaPromptBlock({
      rawIdea: 'New hook',
      inspiration: {
        ...baseDna,
        borrow: {
          vocals: false,
          soundGroove: true,
          tempoBpm: true,
          lyricCadence: false,
        },
      },
    })
    expect(grooveAndBpm).not.toContain('baritone')
    expect(grooveAndBpm).toContain('swung groove')
    expect(grooveAndBpm).toContain('BPM: 92')
    expect(grooveAndBpm).not.toContain('Tight 8-syllable')
  })
})
