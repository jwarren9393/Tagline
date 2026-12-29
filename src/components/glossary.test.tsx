// @vitest-environment happy-dom
import { useState } from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GlossarySheet } from '@/components/GlossarySheet'
import { NewSongIntake } from '@/components/IntakeForms'
import {
  GLOSSARY_CATEGORIES,
  MUSIC_GLOSSARY,
  appendStyleTerm,
  findGlossaryEntry,
  searchGlossary,
} from '@/data/musicGlossary'
import { db } from '@/db/taglineDb'
import { GlossaryService, clearGlossaryCache } from '@/services/glossaryService'
import type { NanoGptClient } from '@/services/nanogptClient'
import type { InspirationDna, SongIdea } from '@/types/tagline'

function makeGlossaryService(chatFn: ReturnType<typeof vi.fn>): GlossaryService {
  return new GlossaryService({ chat: chatFn } as unknown as NanoGptClient)
}

describe('Musical Terms Glossary, AI Explainer & DNA Blueprint UI', () => {
  beforeEach(async () => {
    clearGlossaryCache()
    await Promise.all([
      db.sessions.clear(),
      db.vibeVault.clear(),
      db.drafts.clear(),
      db.voiceMemos.clear(),
      db.kv.clear(),
    ])
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('ships ~80–100 curated Suno-useful entries across all 5 categories with matching helpers', () => {
    expect(MUSIC_GLOSSARY.length).toBeGreaterThanOrEqual(80)
    expect(MUSIC_GLOSSARY.length).toBeLessThanOrEqual(110)

    for (const cat of GLOSSARY_CATEGORIES) {
      const count = MUSIC_GLOSSARY.filter((e) => e.category === cat).length
      expect(count).toBeGreaterThanOrEqual(10)
    }

    expect(findGlossaryEntry('airy/breathy')?.category).toBe('Texture & Tone')
    expect(findGlossaryEntry('half-time trap bounce')?.category).toBe('Groove & Rhythm')
    expect(findGlossaryEntry('warm analog tape')?.term).toBe('analog tape warmth')

    expect(searchGlossary('falsetto').some((e) => e.term === 'falsetto')).toBe(true)
    expect(searchGlossary('whistle register')).toHaveLength(1)
    expect(searchGlossary('', 'Production & Mix').every((e) => e.category === 'Production & Mix')).toBe(
      true,
    )

    expect(appendStyleTerm('', 'falsetto')).toBe('falsetto')
    expect(appendStyleTerm('indie rock', 'falsetto')).toBe('indie rock, falsetto')
    expect(appendStyleTerm('indie rock, falsetto', 'Falsetto')).toBe('indie rock, falsetto')
  })

  it('filters GlossarySheet, supports + Add, caches Explain deeper with AI, and handles zero-hit AI fallback', async () => {
    const user = userEvent.setup()
    const chatMock = vi.fn(async (opts: { user: string }) => {
      if (opts.user.includes('falsetto')) {
        return JSON.stringify({
          term: 'falsetto',
          category: 'Vocal Moves & Delivery',
          meaning: 'An airy high register floated softly above chest voice.',
          vibe_cue: 'weightless, vulnerable high float',
          deeper_explanation:
            'Falsetto thins out the vocal weight for dreamy, fragile peaks in verses or choruses. Pair it with warm sub-bass or sparse keys in Suno.',
          examples: ['Late-night nocturnal R&B slow jams', '70s disco-soul chorus hooks'],
        })
      }
      return JSON.stringify({
        term: 'sprechgesang',
        category: 'Vocal Moves & Delivery',
        meaning: 'Half-spoken, half-sung phrasing sitting tightly on the rhythm.',
        vibe_cue: 'theatrical, sharp talk-singing',
        deeper_explanation:
          'Bridges spoken dialogue and pitched melody. Great in Suno when you want sardonic, story-forward indie or post-punk verses.',
        examples: ['Post-punk talk-singing verses', 'Cabaret-influenced art rock'],
      })
    })
    const svc = makeGlossaryService(chatMock)
    const onAddTerm = vi.fn()

    render(
      <GlossarySheet
        open={true}
        onClose={() => {}}
        onAddTerm={onAddTerm}
        service={svc}
      />,
    )

    // Filter by category
    await user.click(screen.getByRole('button', { name: 'Groove & Rhythm' }))
    expect(screen.getByText('half-time trap bounce')).toBeInTheDocument()
    expect(screen.queryByText('lyric soprano')).not.toBeInTheDocument()

    // Search local term and use + Add
    await user.click(screen.getByRole('button', { name: 'All' }))
    const search = screen.getByLabelText('Search musical terms')
    await user.type(search, 'falsetto')
    expect(screen.getByRole('heading', { name: 'falsetto' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add falsetto to Style' }))
    expect(onAddTerm).toHaveBeenCalledWith('falsetto')

    // Explain deeper with AI + cache verification (scoped to the falsetto card)
    const falsettoCard = screen.getByRole('heading', { name: 'falsetto' }).closest('article')!
    await user.click(within(falsettoCard).getByRole('button', { name: 'Explain deeper with AI' }))
    await waitFor(() => {
      expect(within(falsettoCard).getByText(/Falsetto thins out the vocal weight/i)).toBeInTheDocument()
    })
    expect(within(falsettoCard).getByText(/Late-night nocturnal R&B slow jams/i)).toBeInTheDocument()
    expect(chatMock).toHaveBeenCalledTimes(1)

    // Tapping again hits in-memory session cache (no extra LLM call)
    await user.click(within(falsettoCard).getByRole('button', { name: /Explain deeper with AI/i }))
    expect(chatMock).toHaveBeenCalledTimes(1)

    // Zero-hit AI fallback
    await user.clear(search)
    await user.type(search, 'sprechgesang')
    expect(screen.getByText(/No local glossary entries matched/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ask AI to define "sprechgesang"' }))
    await waitFor(() => {
      expect(screen.getByText(/Half-spoken, half-sung phrasing/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/Bridges spoken dialogue and pitched melody/i)).toBeInTheDocument()
    expect(chatMock).toHaveBeenCalledTimes(2)
  })

  it('supports Borrow What? toggles, Save to Vibe Vault, and tap-to-define popovers on DNA tags', async () => {
    const user = userEvent.setup()
    const chatMock = vi.fn(async () =>
      JSON.stringify({
        term: 'melismatic runs',
        category: 'Vocal Moves & Delivery',
        meaning: 'Sliding gracefully across several fast notes on a single syllable.',
        vibe_cue: 'expressive, liquid soul riffs',
        deeper_explanation: 'Adds emotional ornament at the ends of chorus phrases in Suno.',
        examples: ['Classic 90s R&B ballads'],
      }),
    )
    const svc = makeGlossaryService(chatMock)

    const initialDna: InspirationDna = {
      artist: 'Reference Artist',
      songTitle: 'Reference Song',
      summary: 'Warm mid-tempo R&B slow jam with intimate breathy vocals.',
      vocalTags: ['melismatic runs', 'airy/breathy'],
      soundGrooveTags: ['swung groove', 'warm analog tape'],
      cadenceNotes: ['Short punchy lines with tight internal rhymes'],
      borrow: {
        vocals: true,
        soundGroove: true,
        tempoBpm: true,
        lyricCadence: true,
      },
      audioProfile: { bpm: 94, durationSeconds: 218, source: 'deezer' },
      sources: ['deezer', 'user_paste'],
    }

    let latestIdea: SongIdea | null = null
    function ControlledIntake() {
      const [idea, setIdea] = useState<SongIdea>({
        rawIdea: 'Test idea',
        mode: 'generate',
        titleHint: 'Midnight Porch',
        inspiration: initialDna,
      })
      latestIdea = idea
      return (
        <NewSongIntake
          idea={idea}
          onChange={setIdea}
          onSubmit={() => {}}
          running={false}
          glossaryService={svc}
        />
      )
    }

    render(<ControlledIntake />)

    // Borrow What? toggle chips all default on
    const vocalsToggle = screen.getByRole('button', { name: 'Vocals' })
    const grooveToggle = screen.getByRole('button', { name: 'Sound & groove' })
    const tempoToggle = screen.getByRole('button', { name: 'Tempo / BPM' })
    const cadenceToggle = screen.getByRole('button', { name: 'Lyric cadence' })

    expect(vocalsToggle).toHaveAttribute('aria-pressed', 'true')
    expect(grooveToggle).toHaveAttribute('aria-pressed', 'true')
    expect(tempoToggle).toHaveAttribute('aria-pressed', 'true')
    expect(cadenceToggle).toHaveAttribute('aria-pressed', 'true')

    await user.click(grooveToggle)
    expect(grooveToggle).toHaveAttribute('aria-pressed', 'false')
    expect(latestIdea!.inspiration?.borrow?.soundGroove).toBe(false)
    expect(latestIdea!.inspiration?.borrow?.vocals).toBe(true)

    // Save to Vibe Vault writes suno-safe tags into Dexie
    await user.click(screen.getByRole('button', { name: 'Save to Vibe Vault' }))
    await waitFor(async () => {
      const vibes = await db.vibeVault.toArray()
      expect(vibes).toHaveLength(1)
      expect(vibes[0].name).toBe('Midnight Porch')
      expect(vibes[0].styleSeed).toContain('swung groove')
      expect(vibes[0].styleSeed).toContain('melismatic runs')
      expect(vibes[0].styleSeed?.toLowerCase()).not.toContain('reference artist')
    })

    // Tap-to-define popover on extracted DNA tag
    await user.click(screen.getByRole('button', { name: 'melismatic runs' }))
    const popover = screen.getByTestId('dna-tag-popover')
    expect(popover).toBeInTheDocument()
    expect(popover).toHaveTextContent(/Sliding gracefully across several fast notes/i)

    await user.click(screen.getByRole('button', { name: 'Explain deeper with AI' }))
    await waitFor(() => {
      expect(popover).toHaveTextContent(/Adds emotional ornament at the ends of chorus phrases/i)
    })

    // Shortcut opens full GlossarySheet filtered to that term
    await user.click(screen.getByRole('button', { name: 'Open in Glossary' }))
    expect(screen.getByRole('dialog', { name: 'Musical Terms Glossary' })).toBeInTheDocument()
    expect(screen.getByLabelText('Search musical terms')).toHaveValue('melismatic runs')
  })
})
