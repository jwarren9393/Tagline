// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { ResultsWorkspace } from '@/components/ResultsWorkspace'
import { ReviewChangesSheet, type PendingSongChange } from '@/components/ReviewChangesSheet'
import { EvalPanel } from '@/components/EvalPanel'
import {
  buildJudgeRefineMessage,
  formatJudgeDisplayNotes,
  normalizeJudgeItems,
} from '@/services/llmJudge'
import { FieldWandService } from '@/services/fieldWand'
import { NewSongIntake } from '@/components/IntakeForms'
import { BrowseModelsSheet } from '@/components/BrowseModelsSheet'
import { ApiConnectionScreen } from '@/screens/ApiConnectionScreen'
import { HistoryScreen } from '@/screens/HistoryScreen'
import { LyricPipeline } from '@/services/lyricPipeline'
import { nanogptCatalogService } from '@/services/nanogptCatalogService'
import { PipelineCancelledError } from '@/services/nanogptClient'
import type { InspirationDna, SongIdea } from '@/types/tagline'
import { useState } from 'react'
import { db, getApiKey, getSettings, upsertSession } from '@/db/taglineDb'
import {
  kGoodLyricsFixture as kGoodLyrics,
  kGoodStyleFixture as kGoodStyle,
  kGoodExcludeFixture as kGoodExclude,
} from '@/data/evalFixtures'

describe('App, Settings Hub, Vibe Vault & Parity Flows', () => {
  beforeEach(async () => {
    localStorage.clear()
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
  })

  it('renders the compact Tagline header, segmented pill nav, and Settings link', () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Tagline' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /settings/i })).toHaveAttribute('href', '/settings')
    expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rescue' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Write' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Session' })).toBeInTheDocument()
  })

  it('navigates Settings Hub -> API & connection, saves key, toggles endpoint & Split-Model', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <App />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /API & models/i }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'API & connection' })).toBeInTheDocument()
    })

    const keyInput = screen.getByLabelText('NanoGPT API key')
    await user.type(keyInput, 'sk-local-test')
    await user.click(screen.getByRole('button', { name: 'Save API key' }))

    await waitFor(async () => {
      expect(await getApiKey()).toBe('sk-local-test')
    })

    const subToggle = screen.getByRole('switch', { name: 'Use subscription API' })
    expect(subToggle).toHaveAttribute('aria-checked', 'true')
    await user.click(subToggle)
    await waitFor(async () => {
      expect((await getSettings()).nanogpt_use_subscription).toBe(false)
    })

    const splitToggle = screen.getByRole('switch', { name: 'Split-Model Mode' })
    expect(
      screen.getByText(/Keep a fast model \(like DeepSeek Flash\) for Style, DNA, Rhymes & Glossary/i),
    ).toBeInTheDocument()
    await user.click(splitToggle)
    await waitFor(async () => {
      expect((await getSettings()).nanogpt_split_model_enabled).toBe(true)
    })
    expect(screen.getByText('Fast / Prep Model')).toBeInTheDocument()
  })

  it('supports multi-select Mood picker in New Song', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    const moodTrigger = screen.getByRole('button', { name: 'Mood selector' })
    await user.click(moodTrigger)

    await user.click(screen.getByRole('option', { name: 'Bittersweet' }))
    await user.click(screen.getByRole('option', { name: 'Nostalgic' }))

    expect(moodTrigger).toHaveTextContent('2 selected: Bittersweet, Nostalgic')
  })

  it('keeps New and Rescue drafts isolated when opening a session from History', async () => {
    const user = userEvent.setup()
    await upsertSession({
      id: 'hist-1',
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
      idea: {
        rawIdea: 'Old saved session idea',
        mode: 'generate',
      },
      result: {
        title: 'Saved Midnight Song',
        lyrics: kGoodLyrics,
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
      },
      pinned: true,
      tags: [],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    const newIdeaBox = screen.getByLabelText('Song idea')
    await user.type(newIdeaBox, 'My active new song draft')

    await user.click(screen.getByRole('button', { name: 'Rescue' }))
    const rescueLyricsBox = screen.getByRole('textbox', { name: /Original lyrics/i })
    await user.click(rescueLyricsBox)
    await user.paste('[Verse 1] My active rescue paste that should stay safe here')

    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saved Midnight Song' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Saved Midnight Song' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Saved Midnight Song')
    })

    await user.click(screen.getByRole('button', { name: 'New' }))
    expect(screen.getByLabelText('Song idea')).toHaveValue('My active new song draft')

    await user.click(screen.getByRole('button', { name: 'Rescue' }))
    expect(screen.getByRole('textbox', { name: /Original lyrics/i })).toHaveValue(
      '[Verse 1] My active rescue paste that should stay safe here',
    )
  })

  it('saves a vibe from Session and applies it in New Song Vibe Vault', async () => {
    const user = userEvent.setup()
    await upsertSession({
      id: 'vibe-sess-1',
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
      idea: { rawIdea: 'Warm vinyl soul', mode: 'generate' },
      result: {
        title: 'Velvet Porch',
        lyrics: kGoodLyrics,
        stylePrompt: 'warm soul, brushed snare, dry vocal',
        excludeStyles: 'metal, trap',
      },
      tags: [],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Velvet Porch' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Velvet Porch' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Save vibe' }))

    await waitFor(async () => {
      expect(await db.vibeVault.count()).toBe(1)
    })

    await user.click(screen.getByRole('button', { name: 'New' }))
    await user.click(screen.getByRole('button', { name: 'Vibe Vault' }))
    await waitFor(() => {
      expect(screen.getByText('Velvet Porch')).toBeInTheDocument()
    })
    await user.click(screen.getByText('Velvet Porch'))

    expect(screen.getByLabelText('Reference vibes (optional)')).toHaveValue(
      'warm soul, brushed snare, dry vocal',
    )
  })

  it('hands off Songwriting draft to Lyric Rescue with BPM carried over', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Write' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Working title')).toBeInTheDocument()
    })

    const titleBox = screen.getByLabelText('Working title')
    await user.clear(titleBox)
    await user.type(titleBox, 'Harbor Line')

    const genreMoodBox = screen.getByLabelText('Target genre / mood')
    await user.type(genreMoodBox, 'indie folk, overcast')

    const lyricsBox = screen.getByLabelText('Draft lyrics')
    await user.clear(lyricsBox)
    await user.paste('[Verse 1]\nCold coffee by the window glass and ferry horns outside')

    await user.click(screen.getByRole('button', { name: 'Send to Lyric Rescue' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Title (optional)')).toHaveValue('Harbor Line')
    })
    expect(screen.getByRole('textbox', { name: /Original lyrics/i })).toHaveValue(
      '[Verse 1]\nCold coffee by the window glass and ferry horns outside',
    )
    expect(screen.getByLabelText('Original Style (optional)')).toHaveValue(
      'indie folk, overcast',
    )
  })

  it('renders single-screen Session workspace with field wands and mode-aware More menu without removed UI', async () => {
    const user = userEvent.setup()
    await upsertSession({
      id: 'meta-sess-1',
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
      idea: { rawIdea: 'Train yard blues', mode: 'generate' },
      result: {
        title: 'Freight Line',
        lyrics: kGoodLyrics,
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
        notes: 'Pass summary note for testing.',
      },
      tags: [],
    })
    await upsertSession({
      id: 'rescue-sess-1',
      createdAt: '2026-12-27T01:00:00.000Z',
      updatedAt: '2026-12-27T01:00:00.000Z',
      idea: {
        rawIdea: 'Rescue draft',
        mode: 'rescue',
        rescue: { lyrics: kGoodLyrics },
      },
      result: {
        title: 'Rescued Freight',
        lyrics: kGoodLyrics,
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
      },
      tags: ['rescue'],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    // Open New-mode session
    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Freight Line' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Freight Line' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Refine whole song' })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'AI Review' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Song title' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Lyrics' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Style Prompt' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Exclude Styles' })).toBeInTheDocument()

    // Verify Suno-matched DOM order: action bar -> Lyrics -> Style Prompt -> Exclude Styles -> Title -> AI Review
    const refineWholeSongBtn = screen.getByRole('button', { name: 'Refine whole song' })
    const lyricsInput = screen.getByLabelText('Lyrics')
    const styleInput = screen.getByLabelText('Style Prompt')
    const excludeInput = screen.getByLabelText('Exclude Styles')
    const titleInput = screen.getByLabelText('Song title')
    const titleWandBtn = screen.getByRole('button', { name: 'AI wand for Song title' })
    const copyTitleBtn = screen.getByRole('button', { name: 'Copy title' })
    const aiReviewBtn = screen.getByRole('button', { name: 'AI Review' })

    const isBefore = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

    expect(isBefore(refineWholeSongBtn, lyricsInput)).toBe(true)
    expect(isBefore(lyricsInput, styleInput)).toBe(true)
    expect(isBefore(styleInput, excludeInput)).toBe(true)
    expect(isBefore(excludeInput, titleInput)).toBe(true)
    expect(isBefore(excludeInput, titleWandBtn)).toBe(true)
    expect(isBefore(excludeInput, copyTitleBtn)).toBe(true)
    expect(isBefore(titleInput, aiReviewBtn)).toBe(true)

    // Removed features must be absent (including old Refine Chat tab bar, standalone rewrite buttons, and syllable pills)
    expect(screen.queryByRole('button', { name: 'Lyrics & Style' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Refine Chat' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Make more specific' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Regen Section' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Section to regenerate')).not.toBeInTheDocument()
    expect(screen.queryByText(/\bsyl$/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Share Suno Pack/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /A\/B test/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Lines & Locks/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Diff$/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/Takes & Links/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Suno feedback notes/i)).not.toBeInTheDocument()

    // Exact Suno character-count gauges remain visible under Lyrics, Style, and Exclude
    expect(screen.getByText(/\d+\s*\/\s*5000/)).toBeInTheDocument()
    expect(screen.getAllByText(/\d+\s*\/\s*1000/)).toHaveLength(2)

    // Open More menu for New mode labels + Tags + Pass notes
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitem', { name: 'Export .tagline.json' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Save vibe' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Regenerate' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Edit as new idea' })).toBeInTheDocument()
    expect(screen.getByText('Pass summary note for testing.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Add tag'), 'acoustic{Enter}')
    expect(screen.getByRole('button', { name: 'Remove tag acoustic' })).toBeInTheDocument()

    // Switch to Rescue-mode session and verify mode-aware labels
    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Rescued Freight' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Rescued Freight' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitem', { name: 'Re-rescue' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Edit rescue paste' })).toBeInTheDocument()
  })

  it('supports ReviewChangesSheet Accept and Reject actions', async () => {
    const user = userEvent.setup()
    const change: PendingSongChange = {
      id: 'chg_1',
      label: 'Make more specific',
      source: 'refine',
      baseResult: {
        title: 'Test Song',
        lyrics: '[Verse 1]\nOld vague line',
        stylePrompt: 'folk',
        excludeStyles: '',
      },
      proposedResult: {
        title: 'Test Song',
        lyrics: '[Verse 1]\nNew concrete line',
        stylePrompt: 'folk',
        excludeStyles: '',
      },
      summary: 'Tightened Verse 1.',
    }

    let accepted: PendingSongChange | null = null
    let rejected = false

    const { rerender } = render(
      <ReviewChangesSheet
        change={change}
        onAccept={(c) => {
          accepted = c
        }}
        onReject={() => {
          rejected = true
        }}
      />,
    )

    expect(screen.getByRole('dialog', { name: 'Review Changes' })).toBeInTheDocument()
    expect(screen.getByText('Old vague line')).toBeInTheDocument()
    expect(screen.getAllByText('New concrete line').length).toBeGreaterThanOrEqual(2)

    await user.click(screen.getByRole('button', { name: 'Accept' }))
    expect(accepted).not.toBeNull()

    await user.click(screen.getByRole('button', { name: 'Reject' }))
    expect(rejected).toBe(true)

    rerender(
      <ReviewChangesSheet
        change={null}
        onAccept={() => {}}
        onReject={() => {}}
      />,
    )
    expect(screen.queryByRole('dialog', { name: 'Review Changes' })).not.toBeInTheDocument()
  })

  it('renders unified collapsible AI Review inside EvalPanel', async () => {
    const user = userEvent.setup()
    render(
      <EvalPanel
        llmJudge={{
          score: 88,
          maxScore: 100,
          summary: 'Strong hook and natural phrasing.',
          strengths: ['Earworm chorus'],
          fixes: ['Tighten verse 2 rhyme'],
          ranAt: '2026-12-28T00:00:00.000Z',
        }}
        onRunJudge={() => {}}
      />,
    )

    expect(screen.getByText('88%')).toBeInTheDocument()
    expect(screen.getByText('Strong hook and natural phrasing.')).toBeInTheDocument()
    expect(screen.queryByText('PromptEval')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Collapse AI Review' }))
    expect(screen.queryByText('Strong hook and natural phrasing.')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Expand AI Review' }))
    expect(screen.getByText('Strong hook and natural phrasing.')).toBeInTheDocument()
  })

  it('opens Versions popover, auto-dedupes corrupted versions, and supports delete & keep current only', async () => {
    const user = userEvent.setup()
    // Seed directly into IndexedDB bypassing upsertSession to simulate a legacy corrupted session
    await db.sessions.put({
      id: 'ver-pop-1',
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
      idea: { rawIdea: 'Test song', mode: 'generate' },
      result: {
        title: 'Clean Versions',
        lyrics: '[Verse 1]\nVersion two lyrics',
        stylePrompt: 'folk',
        excludeStyles: '',
      },
      versions: [
        {
          id: 'v0',
          label: 'Initial draft',
          createdAt: '2026-12-27T00:00:00.000Z',
          title: 'Clean Versions',
          lyrics: '[Verse 1]\nVersion one lyrics',
          stylePrompt: 'folk',
          excludeStyles: '',
          source: 'initial',
        },
        {
          id: 'v1',
          label: 'Restored: Initial draft',
          createdAt: '2026-12-27T00:01:00.000Z',
          title: 'Clean Versions',
          lyrics: '[Verse 1]\nVersion one lyrics',
          stylePrompt: 'folk',
          excludeStyles: '',
          source: 'revert',
        },
        {
          id: 'v2',
          label: 'Restored: Restored: Initial draft',
          createdAt: '2026-12-27T00:02:00.000Z',
          title: 'Clean Versions',
          lyrics: '[Verse 1]\nVersion one lyrics',
          stylePrompt: 'folk',
          excludeStyles: '',
          source: 'revert',
        },
        {
          id: 'v3',
          label: 'Second draft',
          createdAt: '2026-12-27T00:03:00.000Z',
          title: 'Clean Versions',
          lyrics: '[Verse 1]\nVersion two lyrics',
          stylePrompt: 'folk',
          excludeStyles: '',
          source: 'refine',
        },
      ],
      tags: [],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Clean Versions' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Clean Versions' }))

    // Auto-deduped from 4 down to 2 distinct versions
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Version history' })).toHaveTextContent('Versions (2)')
    })

    // Open popover and delete Initial draft -> 1 version left (trash button disappears)
    await user.click(screen.getByRole('button', { name: 'Version history' }))
    await user.click(screen.getByRole('button', { name: 'Delete version Initial draft' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Version history' })).toHaveTextContent('Versions (1)')
    })
    expect(screen.queryByRole('button', { name: /Delete version/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Keep current only' })).not.toBeInTheDocument()

    // Persisted cleaned state in IndexedDB
    const stored = await db.sessions.get('ver-pop-1')
    expect(stored?.versions).toHaveLength(1)
    expect(stored?.versions?.[0].id).toBe('v3')
  })

  it('preserves semicolons and em-dashes inside AI Review array items and splits raw newline/bullet fallbacks', () => {
    expect(normalizeJudgeItems(['Sharp hook', 'Clear imagery'])).toEqual([
      'Sharp hook',
      'Clear imagery',
    ])
    expect(
      normalizeJudgeItems([
        'Verse 2: replace the coffee mug line; ground it in the ten-year timeline — keep the spoken cadence',
      ]),
    ).toEqual([
      'Verse 2: replace the coffee mug line; ground it in the ten-year timeline — keep the spoken cadence',
    ])
    expect(
      normalizeJudgeItems('- Fix verse 1; keep the hook\n- Cut cliché in bridge — stay blunt'),
    ).toEqual([
      'Fix verse 1; keep the hook',
      'Cut cliché in bridge — stay blunt',
    ])

    const formatted = formatJudgeDisplayNotes({
      score: 80,
      maxScore: 100,
      summary: 'Solid draft.',
      strengths: ['Earworm hook — strong vocal cadence'],
      fixes: ['Tighten verse 2; drop the face-down phone prop'],
      ranAt: '2026-12-28T00:00:00.000Z',
    })
    expect(formatted).toContain('- Earworm hook — strong vocal cadence')
    expect(formatted).toContain('- Tighten verse 2; drop the face-down phone prop')

    expect(buildJudgeRefineMessage(['Fix verse 2'], 'Keep it upbeat')).toContain(
      'Keep it upbeat',
    )
    expect(buildJudgeRefineMessage(['Fix verse 2'], 'Keep it upbeat')).toContain(
      '1. Fix verse 2',
    )
    expect(buildJudgeRefineMessage(['Fix verse 2'], '')).toContain('1. Fix verse 2')
  })

  it('keeps suggestions containing semicolons and em-dashes as one intact checkbox and supports selective Apply', async () => {
    const user = userEvent.setup()
    const onApplySelected = vi.fn()

    const richFix =
      'Verse 2: swap the empty chair prop; anchor it in the ten-year timeline — keep the spoken drawl'

    render(
      <EvalPanel
        llmJudge={{
          score: 76,
          maxScore: 100,
          summary: 'Good bones.',
          strengths: ['Strong imagery — honest spoken voice; repeating hook lands'],
          fixes: [richFix, 'Cut cliché in bridge'],
          ranAt: '2026-12-28T00:00:00.000Z',
        }}
        onRunJudge={() => {}}
        onApplySelected={onApplySelected}
      />,
    )

    // Semicolon / em-dash items stay intact as single rows
    expect(
      screen.getByText('Strong imagery — honest spoken voice; repeating hook lands'),
    ).toBeInTheDocument()
    expect(screen.getByText(richFix)).toBeInTheDocument()
    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[0]).toBeChecked()
    expect(checkboxes[1]).toBeChecked()
    expect(screen.getByRole('button', { name: 'Apply selected (2)' })).toBeInTheDocument()

    // Deselect first item
    await user.click(checkboxes[0])
    expect(screen.getByRole('button', { name: 'Apply selected (1)' })).toBeInTheDocument()

    // Trigger Apply selected (1)
    await user.click(screen.getByRole('button', { name: 'Apply selected (1)' }))
    expect(onApplySelected).toHaveBeenCalledWith(['Cut cliché in bridge'])

    // Toggle None / Select all
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    expect(screen.getByRole('button', { name: 'Apply selected (2)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'None' }))
    expect(screen.getByRole('button', { name: 'Apply selected (0)' })).toBeDisabled()
  })

  it('opens Refine whole song modal and submits direction from single-screen Session', async () => {
    const user = userEvent.setup()
    const onRefineWholeSong = vi.fn<(message: string, label?: string) => Promise<string>>(
      async () => 'Proposed coordinated edits ready.',
    )
    const onApplyReviewSelection = vi.fn(async () => {})

    render(
      <ResultsWorkspace
        session={{
          id: 'sess-whole-song',
          createdAt: '2026-12-28T00:00:00.000Z',
          updatedAt: '2026-12-28T00:00:00.000Z',
          idea: { rawIdea: 'Late train home', mode: 'generate' },
          result: {
            title: 'Last Train',
            lyrics: '[Verse 1]\nNeon lights fade out',
            stylePrompt: 'indie folk',
            excludeStyles: '',
            llmJudge: {
              score: 74,
              maxScore: 100,
              summary: 'Needs fresher imagery.',
              strengths: ['Warm pacing'],
              fixes: ['Replace neon lights cliché', 'Sharpen chorus hook'],
              ranAt: '2026-12-28T00:00:00.000Z',
            },
          },
          versions: [],
          tags: [],
        }}
        onUpdateResult={() => {}}
        onUndo={() => {}}
        onRedo={() => {}}
        canUndo={false}
        canRedo={false}
        onSelectVersion={() => {}}
        onRunJudge={async () => {}}
        onRefineWholeSong={onRefineWholeSong}
        onApplyReviewSelection={onApplyReviewSelection}
        onRegeneratePrompt={() => {}}
        onEditAsNewIdea={() => {}}
        busyAction={null}
      />,
    )

    expect(screen.queryByRole('button', { name: 'Refine Chat' })).not.toBeInTheDocument()

    // Uncheck second suggestion and click Apply selected (1)
    const checkboxes = screen.getAllByRole('checkbox')
    await user.click(checkboxes[1])
    await user.click(screen.getByRole('button', { name: 'Apply selected (1)' }))
    expect(onApplyReviewSelection).toHaveBeenCalledWith({
      fixes: ['Replace neon lights cliché'],
      styleRewrite: undefined,
      excludeRewrite: undefined,
      pickedTitle: undefined,
      titleSuggestions: undefined,
    })

    // Open Refine whole song modal and submit direction
    await user.click(screen.getByRole('button', { name: 'Refine whole song' }))
    expect(screen.getByRole('dialog', { name: 'Refine whole song' })).toBeInTheDocument()
    await user.type(
      screen.getByLabelText('Whole song direction'),
      'Make the whole track darker and more stripped-back',
    )
    await user.click(screen.getByRole('button', { name: 'Review edits' }))

    expect(onRefineWholeSong).toHaveBeenCalledWith(
      'Make the whole track darker and more stripped-back',
      'Refine whole song',
    )
  })

  it('preserves prior session when starting New blank session and skips persisting empty rows', async () => {
    const user = userEvent.setup()
    await upsertSession({
      id: 'prior-sess-1',
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
      idea: { rawIdea: 'Rainy bus ride', mode: 'generate' },
      result: {
        title: 'Bus Stop Rain',
        lyrics: kGoodLyrics,
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
        llmJudge: {
          score: 84,
          maxScore: 100,
          summary: 'Nice imagery.',
          strengths: ['Grounded detail'],
          fixes: ['Tighten bridge'],
          ranAt: '2026-12-28T00:00:00.000Z',
        },
      },
      versions: [
        {
          id: 'v-prior-0',
          label: 'Initial Draft',
          createdAt: '2026-12-28T00:00:00.000Z',
          title: 'Bus Stop Rain',
          lyrics: kGoodLyrics,
          stylePrompt: kGoodStyle,
          excludeStyles: kGoodExclude,
          source: 'initial',
        },
      ],
      tags: [],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    // Open prior session from History and make an edit
    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Bus Stop Rain' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Bus Stop Rain' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Bus Stop Rain')
    })

    const titleBox = screen.getByLabelText('Song title')
    await user.clear(titleBox)
    await user.type(titleBox, 'Bus Stop Rain v2')

    // Start New blank session from the More menu
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'New blank session' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('')
    })
    expect(screen.getByLabelText('Lyrics')).toHaveValue('')
    expect(screen.getByLabelText('Style Prompt')).toHaveValue('')
    expect(screen.getByLabelText('Exclude Styles')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Version history' })).not.toBeInTheDocument()

    // Prior session must be preserved intact in Dexie and no blank row created
    await waitFor(async () => {
      const all = await db.sessions.toArray()
      expect(all).toHaveLength(1)
      expect(all[0].id).toBe('prior-sess-1')
      expect(all[0].result.title).toBe('Bus Stop Rain v2')
      expect(all[0].result.llmJudge?.summary).toBe('Nice imagery.')
      expect(all[0].versions).toHaveLength(1)
      expect(all[0].versions?.[0].id).toBe('v-prior-0')
    })
  })

  it('opens Rescue paste directly in Session with Original paste version snapshot', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Rescue' }))

    const openBtn = screen.getByRole('button', { name: 'Open in Session' })
    expect(openBtn).toBeDisabled()

    await user.type(screen.getByLabelText('Title (optional)'), 'Corner Booth')
    const lyricsBox = screen.getByRole('textbox', { name: /Original lyrics/i })
    await user.click(lyricsBox)
    await user.paste('[Verse 1]\nShort paste under forty chars')

    expect(openBtn).toBeEnabled()
    await user.type(screen.getByLabelText('Original Style (optional)'), 'indie folk, dry vocal')
    await user.type(screen.getByLabelText('Original Exclude (optional)'), 'autotune')

    await user.click(openBtn)

    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Corner Booth')
    })
    expect(screen.getByLabelText('Lyrics')).toHaveValue(
      '[Verse 1]\nShort paste under forty chars',
    )
    expect(screen.getByLabelText('Style Prompt')).toHaveValue('indie folk, dry vocal')
    expect(screen.getByLabelText('Exclude Styles')).toHaveValue('autotune')

    const versionsBtn = screen.getByRole('button', { name: 'Version history' })
    expect(versionsBtn).toHaveTextContent('Versions (1)')
    await user.click(versionsBtn)
    expect(screen.getByRole('menuitem', { name: /v1 · Original paste/i })).toBeInTheDocument()
  })

  it('saves untouched blank session paste as Original paste when accepting an AI edit', async () => {
    const user = userEvent.setup()
    const spy = vi.spyOn(FieldWandService.prototype, 'run').mockResolvedValue({
      field: 'lyrics',
      summary: 'Sharpened imagery.',
      proposedText: '[Verse 1]\nCracked vinyl booth by the highway',
    })

    try {
      render(
        <MemoryRouter>
          <App />
        </MemoryRouter>,
      )

      // Go to Session tab (empty state) and click prominent New blank session button
      await user.click(screen.getByRole('button', { name: 'Session' }))
      await user.click(screen.getByRole('button', { name: 'New blank session' }))

      await waitFor(() => {
        expect(screen.getByLabelText('Lyrics')).toHaveValue('')
      })

      // Paste straight from Suno
      const lyricsBox = screen.getByLabelText('Lyrics')
      await user.click(lyricsBox)
      await user.paste('[Verse 1]\nOld booth by the road')

      // Trigger Lyrics wand AI rewrite and Accept in ReviewChangesSheet
      await user.click(screen.getByRole('button', { name: 'AI wand for Lyrics' }))
      await user.click(screen.getByRole('button', { name: 'Rewrite lyrics' }))
      await waitFor(() => {
        expect(screen.getByRole('dialog', { name: 'Review Changes' })).toBeInTheDocument()
      })
      await user.click(screen.getByRole('button', { name: 'Accept' }))

      await waitFor(() => {
        expect(screen.getByLabelText('Lyrics')).toHaveValue(
          '[Verse 1]\nCracked vinyl booth by the highway',
        )
      })

      const versionsBtn = screen.getByRole('button', { name: 'Version history' })
      expect(versionsBtn).toHaveTextContent('Versions (2)')
      await user.click(versionsBtn)
      expect(screen.getByRole('menuitem', { name: /v1 · Original paste/i })).toBeInTheDocument()
      expect(screen.getByRole('menuitem', { name: /v2 · Lyrics wand edit.*Current/i })).toBeInTheDocument()

      const stored = await db.sessions.toArray()
      expect(stored).toHaveLength(1)
      expect(stored[0].versions?.[0].label).toBe('Original paste')
      expect(stored[0].versions?.[0].lyrics).toBe('[Verse 1]\nOld booth by the road')
      expect(stored[0].versions?.[1].label).toBe('Lyrics wand edit')
      expect(stored[0].versions?.[1].lyrics).toBe('[Verse 1]\nCracked vinyl booth by the highway')
    } finally {
      spy.mockRestore()
    }
  })

  it('treats tag-only drafts as empty in Flow check and reports clearly when clicked', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Write' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Draft lyrics')).toBeInTheDocument()
    })

    // Default blank draft contains `[Verse 1]\n\n[Chorus]\n`
    expect(screen.getByText('Start writing to check syllable flow')).toBeInTheDocument()
    expect(screen.queryByText(/Syllable flow looks even across sections/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Flow check' }))
    expect(screen.getByRole('status')).toHaveTextContent(/No lyric lines to analyze yet/i)
    expect(screen.queryByRole('dialog', { name: 'Flow Check' })).not.toBeInTheDocument()
  })

  it('hands off a Write draft via Open in Session while preserving the prior session in Dexie', async () => {
    const user = userEvent.setup()
    await upsertSession({
      id: 'prior-session-1',
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
      idea: { rawIdea: 'Existing session', mode: 'generate' },
      result: {
        title: 'Keep Me Safe',
        lyrics: '[Verse 1]\nStill saved in Dexie',
        stylePrompt: 'folk',
        excludeStyles: '',
      },
      versions: [],
      pinned: false,
      tags: [],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    // Open the prior session first
    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Keep Me Safe' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Keep Me Safe' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Keep Me Safe')
    })

    // Switch to Write, enter draft content, and click Open in Session
    await user.click(screen.getByRole('button', { name: 'Write' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Working title')).toBeInTheDocument()
    })
    await user.clear(screen.getByLabelText('Working title'))
    await user.type(screen.getByLabelText('Working title'), 'Harbor Fog')
    const lyricsBox = screen.getByLabelText('Draft lyrics')
    await user.clear(lyricsBox)
    await user.click(lyricsBox)
    await user.paste('[Verse 1]\nSalt on the rusted rail')

    await user.click(screen.getByRole('button', { name: 'Open in Session' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Harbor Fog')
    })
    expect(screen.getByLabelText('Lyrics')).toHaveValue('[Verse 1]\nSalt on the rusted rail')

    const versionsBtn = screen.getByRole('button', { name: 'Version history' })
    expect(versionsBtn).toHaveTextContent('Versions (1)')
    await user.click(versionsBtn)
    expect(screen.getByRole('menuitem', { name: /v1 · Original paste/i })).toBeInTheDocument()

    const stored = await db.sessions.toArray()
    expect(stored.some((s) => s.id === 'prior-session-1')).toBe(true)
    expect(stored.some((s) => s.result.title === 'Harbor Fog')).toBe(true)
  })

  it('requires confirmation before deleting a draft and shows live Boneyard and Memos count badges', async () => {
    const user = userEvent.setup()
    const now = '2026-12-28T10:00:00.000Z'
    await db.drafts.put({
      id: 'draft-badge-1',
      title: 'Night Ferry',
      lyrics: '[Verse 1]\nWater under steel',
      boneyard: 'spare hook one\n\nspare hook two\nspare hook three',
      notes: '',
      bpm: 96,
      createdAt: now,
      updatedAt: now,
    })
    await db.voiceMemos.put({
      id: 'memo-badge-1',
      draftId: 'draft-badge-1',
      title: 'Take 1',
      mimeType: 'audio/webm',
      durationMs: 2500,
      blob: new Blob(['audio-1'], { type: 'audio/webm' }),
      createdAt: now,
    })
    await db.voiceMemos.put({
      id: 'memo-badge-2',
      draftId: 'draft-badge-1',
      title: 'Take 2',
      mimeType: 'audio/webm',
      durationMs: 3200,
      blob: new Blob(['audio-2'], { type: 'audio/webm' }),
      createdAt: now,
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Write' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Boneyard (3)' })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Memos (2)' })).toBeInTheDocument()

    // Open Drafts sheet and verify delete confirmation protects the draft
    await user.click(screen.getByRole('button', { name: /Night Ferry/i }))
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Drafts' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Delete Night Ferry' }))
    expect(await db.drafts.count()).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await db.drafts.count()).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Delete Night Ferry' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(async () => {
      expect(await db.drafts.get('draft-badge-1')).toBeUndefined()
    })
  })

  it('supports Rescue mode presets, manual toggle overrides, and intent starter chips', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Rescue' }))

    const lightBtn = screen.getByRole('button', { name: 'Light polish' })
    const heavyBtn = screen.getByRole('button', { name: 'Heavy remaster' })
    const vibeBtn = screen.getByRole('button', { name: 'Vibe shift' })

    const preserve = screen.getByRole('switch', { name: /Preserve structure/i })
    const tighten = screen.getByRole('switch', { name: /Tighten verse length/i })
    const chorus = screen.getByRole('switch', { name: /Rewrite chorus/i })
    const rhymes = screen.getByRole('switch', { name: /Punch up rhymes/i })
    const cliches = screen.getByRole('switch', { name: /Cut clichés \/ AI-slop/i })
    const style = screen.getByRole('switch', { name: /Remaster Style/i })

    // Default matches Vibe shift
    expect(vibeBtn).toHaveAttribute('aria-pressed', 'true')
    expect(preserve).toHaveAttribute('aria-checked', 'true')
    expect(tighten).toHaveAttribute('aria-checked', 'false')
    expect(chorus).toHaveAttribute('aria-checked', 'false')
    expect(rhymes).toHaveAttribute('aria-checked', 'true')
    expect(cliches).toHaveAttribute('aria-checked', 'true')
    expect(style).toHaveAttribute('aria-checked', 'true')

    // Light polish turns Remaster Style OFF
    await user.click(lightBtn)
    expect(lightBtn).toHaveAttribute('aria-pressed', 'true')
    expect(preserve).toHaveAttribute('aria-checked', 'true')
    expect(tighten).toHaveAttribute('aria-checked', 'false')
    expect(chorus).toHaveAttribute('aria-checked', 'false')
    expect(rhymes).toHaveAttribute('aria-checked', 'true')
    expect(cliches).toHaveAttribute('aria-checked', 'true')
    expect(style).toHaveAttribute('aria-checked', 'false')

    // Heavy remaster flips structure OFF and tighten/chorus/style ON
    await user.click(heavyBtn)
    expect(heavyBtn).toHaveAttribute('aria-pressed', 'true')
    expect(preserve).toHaveAttribute('aria-checked', 'false')
    expect(tighten).toHaveAttribute('aria-checked', 'true')
    expect(chorus).toHaveAttribute('aria-checked', 'true')
    expect(rhymes).toHaveAttribute('aria-checked', 'true')
    expect(cliches).toHaveAttribute('aria-checked', 'true')
    expect(style).toHaveAttribute('aria-checked', 'true')

    // Manual override clears active preset highlight
    await user.click(rhymes)
    expect(rhymes).toHaveAttribute('aria-checked', 'false')
    expect(lightBtn).toHaveAttribute('aria-pressed', 'false')
    expect(heavyBtn).toHaveAttribute('aria-pressed', 'false')
    expect(vibeBtn).toHaveAttribute('aria-pressed', 'false')

    // Intent starter chips populate & append cleanly into Rescue notes without touching Original song idea
    const originalIdeaBox = screen.getByLabelText('Original song idea / intent')
    const notesBox = screen.getByLabelText('Rescue notes / what to fix')
    await user.click(screen.getByRole('button', { name: 'More emotional punch' }))
    expect(notesBox).toHaveValue('More emotional punch')
    expect(originalIdeaBox).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Suno rushed Verse 2' }))
    expect(notesBox).toHaveValue('More emotional punch. Suno rushed Verse 2')
    // Clicking same chip again does not duplicate it
    await user.click(screen.getByRole('button', { name: 'More emotional punch' }))
    expect(notesBox).toHaveValue('More emotional punch. Suno rushed Verse 2')
  })

  it('starts New, Rescue, and blank Write fields empty with real placeholders', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    // New tab fields start empty with placeholders
    const rawIdea = screen.getByLabelText('Song idea')
    expect(rawIdea).toHaveValue('')
    expect(rawIdea).toHaveAttribute('placeholder')
    const titleHint = screen.getByLabelText('Title hint (optional)')
    expect(titleHint).toHaveValue('')
    expect(titleHint).toHaveAttribute('placeholder')

    // Rescue tab fields start empty with placeholders
    await user.click(screen.getByRole('button', { name: 'Rescue' }))
    expect(screen.getByLabelText('Title (optional)')).toHaveValue('')
    const rescueOriginalIdea = screen.getByLabelText('Original song idea / intent')
    expect(rescueOriginalIdea).toHaveValue('')
    expect(rescueOriginalIdea).toHaveAttribute(
      'placeholder',
      'What was this song originally about? Story, POV, tone, or the original prompt you gave Suno...',
    )
    const rescueNotes = screen.getByLabelText('Rescue notes / what to fix')
    expect(rescueNotes).toHaveValue('')
    expect(rescueNotes).toHaveAttribute(
      'placeholder',
      'Keep the late-night tone, cut the neon clichés, smooth out Verse 2.',
    )
    expect(screen.getByRole('textbox', { name: /Original lyrics/i })).toHaveValue('')
    expect(screen.getByLabelText('Original Style (optional)')).toHaveValue('')
    expect(screen.getByLabelText('Original Exclude (optional)')).toHaveValue('')

    // Write tab blank draft starts empty with placeholders
    await user.click(screen.getByRole('button', { name: 'Write' }))
    await waitFor(() => {
      expect(screen.getByLabelText('Working title')).toBeInTheDocument()
    })
    expect(screen.getByLabelText('Working title')).toHaveValue('')
    expect(screen.getByLabelText('Working title')).toHaveAttribute('placeholder', 'Untitled draft')
    expect(screen.getByLabelText('Draft lyrics')).toHaveValue('')
    expect(screen.getByLabelText('Draft lyrics')).toHaveAttribute('placeholder')
  })

  it('renders HistoryScreen search input with left padding to avoid icon overlap', () => {
    render(
      <MemoryRouter>
        <HistoryScreen onOpenSession={() => {}} onReusePrompt={() => {}} />
      </MemoryRouter>,
    )

    const searchInput = screen.getByLabelText('Search history')
    expect(searchInput).toHaveAttribute('placeholder', 'Search prompts, lyrics, tags...')
    expect(searchInput).toHaveClass('pl-10')
  })

  it('toggles collapsible sections open/closed on Session, Rescue, and New tabs (open by default)', async () => {
    const user = userEvent.setup()
    await upsertSession({
      id: 'collapse-sess-1',
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
      idea: { rawIdea: 'Test collapse', mode: 'generate' },
      result: {
        title: 'Collapsible Track',
        lyrics: kGoodLyrics,
        stylePrompt: kGoodStyle,
        excludeStyles: kGoodExclude,
      },
      tags: [],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    // New tab: Inspiration DNA starts expanded and collapses cleanly
    const dnaToggle = screen.getByRole('button', { name: 'Toggle Inspiration DNA section' })
    expect(dnaToggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Artist / group')).toBeInTheDocument()
    await user.click(dnaToggle)
    expect(dnaToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Artist / group')).not.toBeInTheDocument()
    await user.click(dnaToggle)
    expect(dnaToggle).toHaveAttribute('aria-expanded', 'true')

    // Rescue tab: Rescue controls & Original lyrics start expanded and toggle cleanly
    await user.click(screen.getByRole('button', { name: 'Rescue' }))
    const controlsToggle = screen.getByRole('button', { name: 'Toggle Rescue controls section' })
    const origLyricsToggle = screen.getByRole('button', { name: 'Toggle Original lyrics section' })
    expect(controlsToggle).toHaveAttribute('aria-expanded', 'true')
    expect(origLyricsToggle).toHaveAttribute('aria-expanded', 'true')

    await user.click(controlsToggle)
    expect(controlsToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Light polish' })).not.toBeInTheDocument()
    await user.click(controlsToggle)
    expect(controlsToggle).toHaveAttribute('aria-expanded', 'true')

    await user.click(origLyricsToggle)
    expect(origLyricsToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('textbox', { name: /Original lyrics/i })).not.toBeInTheDocument()
    // Header wand stays accessible when collapsed
    expect(screen.getByRole('button', { name: 'AI wand for Original lyrics' })).toBeInTheDocument()
    await user.click(origLyricsToggle)
    expect(origLyricsToggle).toHaveAttribute('aria-expanded', 'true')

    // Session tab: Lyrics, Style Prompt, Exclude Styles start expanded and toggle cleanly
    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Collapsible Track' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Collapsible Track' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Toggle Lyrics section' })).toHaveAttribute('aria-expanded', 'true')
    })
    const lyricsToggle = screen.getByRole('button', { name: 'Toggle Lyrics section' })
    const styleToggle = screen.getByRole('button', { name: 'Toggle Style Prompt section' })
    const excludeToggle = screen.getByRole('button', { name: 'Toggle Exclude Styles section' })
    expect(styleToggle).toHaveAttribute('aria-expanded', 'true')
    expect(excludeToggle).toHaveAttribute('aria-expanded', 'true')

    await user.click(lyricsToggle)
    expect(lyricsToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Lyrics')).not.toBeInTheDocument()
    // Wand, Copy, and char gauge remain accessible in header while collapsed
    expect(screen.getByRole('button', { name: 'AI wand for Lyrics' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy Lyrics' })).toBeInTheDocument()
    expect(screen.getByText(/\d+\s*\/\s*5000/)).toBeInTheDocument()

    await user.click(styleToggle)
    expect(styleToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Style Prompt')).not.toBeInTheDocument()

    await user.click(excludeToggle)
    expect(excludeToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Exclude Styles')).not.toBeInTheDocument()
  })

  it('orders Genre/Mood/Target BPM above Inspiration DNA and wires compact top-right Generate icon button', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()

    function ControlledNew() {
      const [idea, setIdea] = useState<SongIdea>({
        rawIdea: '',
        mode: 'generate',
        titleHint: '',
        referenceVibes: '',
        constraints: '',
        moods: [],
        targetBpm: null,
        inspiration: null,
      })
      return (
        <NewSongIntake
          idea={idea}
          onChange={setIdea}
          onSubmit={onSubmit}
          running={false}
        />
      )
    }

    render(<ControlledNew />)

    const genBtn = screen.getByRole('button', { name: 'Generate Suno-ready output' })
    expect(genBtn).toHaveAttribute('title', 'Generate Suno-ready output')
    expect(genBtn).toBeDisabled()
    expect(genBtn).toHaveClass('h-11', 'w-11', 'rounded-xl')

    // Confirm Genre template, Mood, and Target BPM appear BEFORE Inspiration DNA in DOM order
    const genreLabel = screen.getByLabelText('Genre template')
    const moodBtn = screen.getByRole('button', { name: 'Mood selector' })
    const bpmInput = screen.getByLabelText('Target BPM (optional)')
    const dnaToggle = screen.getByRole('button', { name: 'Toggle Inspiration DNA section' })

    expect(genreLabel.compareDocumentPosition(dnaToggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(moodBtn.compareDocumentPosition(dnaToggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(bpmInput.compareDocumentPosition(dnaToggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await user.type(screen.getByLabelText('Song idea'), 'Late night ferry ride')
    expect(genBtn).toBeEnabled()
    await user.click(genBtn)
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('shows Inspiration DNA preview card, supports Use BPM and Clear DNA, and uses plain-English subtitle', async () => {
    const user = userEvent.setup()
    const extracted: InspirationDna = {
      artist: 'Phoebe Bridgers',
      songTitle: 'Motion Sickness',
      pastedExcerpt: 'Short conversational line for pacing',
      summary: 'Dry, intimate indie rock with conversational phrasing.',
      lyricCraft: ['Short conversational lines with sudden emotional pivots'],
      musicBrainzTags: ['indie rock', 'folk', 'singer-songwriter'],
      sources: ['musicbrainz', 'deezer', 'user_paste'],
      audioProfile: {
        bpm: 107.2,
        durationSeconds: 225,
        source: 'deezer',
      },
    }
    const onExtractDna = vi.fn(async () => extracted)

    function ControlledDna() {
      const [idea, setIdea] = useState<SongIdea>({
        rawIdea: '',
        mode: 'generate',
        targetBpm: null,
        inspiration: null,
      })
      return (
        <NewSongIntake
          idea={idea}
          onChange={setIdea}
          onSubmit={() => {}}
          onExtractDna={onExtractDna}
          running={false}
        />
      )
    }

    render(<ControlledDna />)

    expect(
      screen.getByText('Match the tempo, mood, and phrasing of a reference song—without copying its lyrics.'),
    ).toBeInTheDocument()

    await user.type(screen.getByLabelText('Artist / group'), 'Phoebe Bridgers')
    await user.type(screen.getByLabelText('Song title'), 'Motion Sickness')
    await user.click(screen.getByRole('button', { name: 'Extract DNA' }))

    await waitFor(() => {
      expect(screen.getByTestId('dna-preview-card')).toBeInTheDocument()
    })
    expect(screen.getByText('107 BPM · 3:45 · indie rock, folk, singer-songwriter')).toBeInTheDocument()
    expect(
      screen.getByText(/Short conversational lines with sudden emotional pivots/i),
    ).toBeInTheDocument()

    // One-tap Use BPM populates Target BPM input
    const bpmInput = screen.getByLabelText('Target BPM (optional)')
    expect(bpmInput).toHaveValue(null)
    await user.click(screen.getByRole('button', { name: 'Use BPM' }))
    expect(bpmInput).toHaveValue(107)

    // Clear DNA removes the preview card
    await user.click(screen.getByRole('button', { name: 'Clear DNA' }))
    expect(screen.queryByTestId('dna-preview-card')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Artist / group')).toHaveValue('')
  })

  it('removes the static Inspiration DNA info card from SettingsScreen', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <App />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /API & models/i })).toBeInTheDocument()
    expect(screen.getByText('Universal backup')).toBeInTheDocument()
    expect(screen.getByText('App & storage')).toBeInTheDocument()
    expect(screen.queryByText('Inspiration DNA')).not.toBeInTheDocument()
    expect(screen.queryByText('On intake')).not.toBeInTheDocument()
  })

  it('displays the active lyric-draft model short name near Generate on New', async () => {
    await db.kv.put({
      key: 'app_settings',
      value: {
        nanogpt_model: 'deepseek/deepseek-v4-flash-latest',
        nanogpt_use_subscription: true,
        nanogpt_split_model_enabled: false,
        nanogpt_fast_model: '',
        favorite_models: [],
        favorite_genres: [],
        favorite_moods: [],
      },
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Drafting: deepseek-v4-flash-latest')).toBeInTheDocument()
    })
  })

  it('clears the previous session on a fresh Generate run, preserves it in History, and shows Back to New on cancel', async () => {
    const user = userEvent.setup()
    await upsertSession({
      id: 'old-session-1',
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
      idea: { rawIdea: 'Old song idea', mode: 'generate' },
      result: {
        title: 'Old Stale Song',
        lyrics: '[Verse 1]\nStale lyrics that should disappear',
        stylePrompt: 'stale style',
        excludeStyles: 'stale exclude',
      },
      versions: [
        {
          id: 'v-old-1',
          label: 'Initial Draft',
          createdAt: '2026-12-28T00:00:00.000Z',
          title: 'Old Stale Song',
          lyrics: '[Verse 1]\nStale lyrics that should disappear',
          stylePrompt: 'stale style',
          excludeStyles: 'stale exclude',
          source: 'initial',
        },
      ],
      tags: [],
    })

    let rejectGenerate: (err: Error) => void = () => {}
    const generateSpy = vi
      .spyOn(LyricPipeline.prototype, 'generate')
      .mockImplementation(async ({ onProgress }) => {
        onProgress?.([
          {
            id: 'draft',
            label: 'Drafting lyrics',
            description: 'Drafting song lyrics',
            status: 'running',
            output: 'Streaming first lines…',
          },
        ])
        return new Promise((_, reject) => {
          rejectGenerate = reject
        })
      })

    try {
      render(
        <MemoryRouter>
          <App />
        </MemoryRouter>,
      )

      // Open the old session from History and make an edit before starting a new Generate run
      await user.click(screen.getByRole('link', { name: /history/i }))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Old Stale Song' })).toBeInTheDocument()
      })
      await user.click(screen.getByRole('button', { name: 'Old Stale Song' }))
      await waitFor(() => {
        expect(screen.getByLabelText('Song title')).toHaveValue('Old Stale Song')
      })

      const titleInput = screen.getByLabelText('Song title')
      await user.clear(titleInput)
      await user.type(titleInput, 'Old Stale Song Edited')

      // Switch to New, enter an idea, and trigger Generate
      await user.click(screen.getByRole('button', { name: 'New' }))
      await user.type(screen.getByLabelText('Song idea'), 'A brand new late night highway song')
      await user.click(screen.getByRole('button', { name: 'Generate Suno-ready output' }))

      // Progress card and placeholder should be visible, and stale session fields hidden
      await waitFor(() => {
        expect(screen.getByText('Running multi-pass pipeline…')).toBeInTheDocument()
      })
      expect(
        screen.getByText('Lyrics, style, and title will appear here when complete.'),
      ).toBeInTheDocument()
      expect(screen.queryByLabelText('Song title')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('Lyrics')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('Style Prompt')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Version history' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'AI Review' })).not.toBeInTheDocument()

      // Prior edited session must already be safely flushed to Dexie History
      const preserved = await db.sessions.get('old-session-1')
      expect(preserved?.result.title).toBe('Old Stale Song Edited')

      // Simulate cancelling before any output is saved
      rejectGenerate(new PipelineCancelledError())
      await waitFor(() => {
        expect(
          screen.getByText('Generation stopped. You can resume from the cancelled pass anytime.'),
        ).toBeInTheDocument()
      })
      expect(screen.getByRole('button', { name: 'Back to New' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Open History' })).toBeInTheDocument()
    } finally {
      generateSpy.mockRestore()
    }
  })

  it('displays color-coded uptime badges in BrowseModelsSheet and omits when missing', async () => {
    const user = userEvent.setup()
    nanogptCatalogService.clearRuntimeStatsCache()

    const listSpy = vi.spyOn(nanogptCatalogService, 'listModels').mockResolvedValue([
      {
        id: 'openai/gpt-4o',
        name: 'GPT-4o',
        ownedBy: 'openai',
        category: 'text',
        description: '',
        contextLength: 128000,
        maxOutputTokens: 16000,
        inputPricePerMillion: 2.5,
        outputPricePerMillion: 10,
        supportsReasoning: false,
        supportsVision: true,
        subscriptionIncluded: true,
      },
      {
        id: 'anthropic/claude-flaky',
        name: 'Claude Flaky',
        ownedBy: 'anthropic',
        category: 'text',
        description: '',
        contextLength: 200000,
        maxOutputTokens: 8000,
        inputPricePerMillion: 3,
        outputPricePerMillion: 15,
        supportsReasoning: false,
        supportsVision: false,
        subscriptionIncluded: true,
      },
      {
        id: 'deepseek/down-model',
        name: 'Down Model',
        ownedBy: 'deepseek',
        category: 'text',
        description: '',
        contextLength: 64000,
        maxOutputTokens: 8000,
        inputPricePerMillion: 0.5,
        outputPricePerMillion: 1,
        supportsReasoning: false,
        supportsVision: false,
        subscriptionIncluded: true,
      },
      {
        id: 'google/no-uptime',
        name: 'No Uptime',
        ownedBy: 'google',
        category: 'text',
        description: '',
        contextLength: 128000,
        maxOutputTokens: 8000,
        inputPricePerMillion: 1,
        outputPricePerMillion: 2,
        supportsReasoning: false,
        supportsVision: false,
        subscriptionIncluded: true,
      },
    ])
    const statsSpy = vi
      .spyOn(nanogptCatalogService, 'fetchRuntimeStats')
      .mockImplementation(async (modelId) => {
        if (modelId === 'openai/gpt-4o') {
          return { tokensPerSecond: 120, ttftMs: 250, uptimePercent: 100, providerCount: 1 }
        }
        if (modelId === 'anthropic/claude-flaky') {
          return { tokensPerSecond: 60, ttftMs: 900, uptimePercent: 85, providerCount: 1 }
        }
        if (modelId === 'deepseek/down-model') {
          return { tokensPerSecond: 0, ttftMs: null, uptimePercent: 0, providerCount: 1 }
        }
        return { tokensPerSecond: 80, ttftMs: 400, uptimePercent: null, providerCount: 1 }
      })

    try {
      render(
        <BrowseModelsSheet
          open={true}
          title="Browse NanoGPT Models"
          selectedModel="openai/gpt-4o"
          favoriteModels={[]}
          baseUrl="https://nano-gpt.com/api/subscription/v1"
          onClose={() => {}}
          onSelect={() => {}}
          onToggleFavorite={() => {}}
        />,
      )

      await waitFor(() => {
        expect(screen.getByText('GPT-4o')).toBeInTheDocument()
      })

      const statsButtons = screen.getAllByRole('button', { name: 'Stats' })
      for (const btn of statsButtons) {
        await user.click(btn)
      }

      await waitFor(() => {
        expect(screen.getByText('100% up')).toBeInTheDocument()
        expect(screen.getByText('85% up')).toBeInTheDocument()
        expect(screen.getByText('0% down')).toBeInTheDocument()
      })
      expect(screen.getByText('100% up')).toHaveClass('text-mint')
      expect(screen.getByText('85% up')).toHaveClass('text-amber')
      expect(screen.getByText('0% down')).toHaveClass('text-danger')
      expect(screen.getByText('80 tok/s')).toBeInTheDocument()
    } finally {
      listSpy.mockRestore()
      statsSpy.mockRestore()
    }
  })

  it('shows uptime badges on both selected AI model and Fast / Prep Model cards in ApiConnectionScreen', async () => {
    nanogptCatalogService.clearRuntimeStatsCache()
    await db.kv.put({ key: 'nanogpt_api_key', value: 'sk-test-key' })
    await db.kv.put({
      key: 'app_settings',
      value: {
        nanogpt_model: 'openai/gpt-4o',
        nanogpt_use_subscription: true,
        nanogpt_split_model_enabled: true,
        nanogpt_fast_model: 'deepseek/deepseek-flash',
        favorite_models: [],
        favorite_genres: [],
        favorite_moods: [],
      },
    })

    const listSpy = vi.spyOn(nanogptCatalogService, 'listModels').mockResolvedValue([])
    const statsSpy = vi
      .spyOn(nanogptCatalogService, 'fetchRuntimeStats')
      .mockImplementation(async (modelId) => {
        if (modelId === 'openai/gpt-4o') {
          return { tokensPerSecond: 105, ttftMs: 320, uptimePercent: 99, providerCount: 2 }
        }
        return { tokensPerSecond: 140, ttftMs: 210, uptimePercent: 0, providerCount: 1 }
      })

    try {
      render(
        <MemoryRouter initialEntries={['/settings/api']}>
          <ApiConnectionScreen />
        </MemoryRouter>,
      )

      await waitFor(() => {
        expect(screen.getByText('99% up')).toBeInTheDocument()
        expect(screen.getByText('0% down')).toBeInTheDocument()
      })
      expect(screen.getByText('99% up')).toHaveClass('text-mint')
      expect(screen.getByText('0% down')).toHaveClass('text-danger')
    } finally {
      listSpy.mockRestore()
      statsSpy.mockRestore()
    }
  })
})
