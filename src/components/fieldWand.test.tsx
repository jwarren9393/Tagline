// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { EvalPanel } from '@/components/EvalPanel'
import { FieldWandSheet, type FieldWandRequest } from '@/components/FieldWandSheet'
import { ReviewChangesSheet, type PendingSongChange } from '@/components/ReviewChangesSheet'
import { db } from '@/db/taglineDb'
import {
  FieldWandService,
  buildFieldWandUserPrompt,
  normalizeTitleSuggestions,
} from '@/services/fieldWand'
import { LlmJudge } from '@/services/llmJudge'
import { LyricPipeline } from '@/services/lyricPipeline'
import type { NanoGptClient } from '@/services/nanogptClient'

function fakeClient(response: string): NanoGptClient {
  return {
    chat: vi.fn(async () => response),
  } as unknown as NanoGptClient
}

describe('Contextual Field Wand, Multi-Field Review & Upgraded AI Review', () => {
  beforeEach(async () => {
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

  it('normalizes title suggestions (3–5 deduplicated items) and builds mode-aware prompts', () => {
    expect(
      normalizeTitleSuggestions([
        '1. "Side Door"',
        '- Side Door',
        'Two-Way Glass',
        'Cold Keychain',
        'Last Booth',
        'Extra Sixth Title',
      ]),
    ).toEqual(['Side Door', 'Two-Way Glass', 'Cold Keychain', 'Last Booth', 'Extra Sixth Title'])

    const stylePrompt = buildFieldWandUserPrompt({
      field: 'style',
      currentValue: 'rock',
      instruction: '90s Memphis rap meets gritty blues rock, slower',
      context: { lyrics: '[Verse 1]\nLine here', targetBpm: 82 },
    })
    expect(stylePrompt).toContain('90s Memphis rap meets gritty blues rock, slower')
    expect(stylePrompt).toContain('TARGET BPM: 82')

    const ideaPrompt = buildFieldWandUserPrompt({
      field: 'idea',
      currentValue: 'Parked outside her diner',
      instruction: '',
    })
    expect(ideaPrompt).toContain('expand and sharpen')
  })

  it('handles title wand with 3–5 clickable chips routed to ReviewChangesSheet without silent overwrite', async () => {
    const user = userEvent.setup()
    const svc = new FieldWandService(
      fakeClient(
        JSON.stringify({
          summary: 'Concrete hook-driven titles.',
          title_suggestions: ['Side Door', 'Two-Way Glass', 'Porch Light Off', 'Spare Key'],
        }),
      ),
    )

    let proposed: PendingSongChange | null = null
    const request: FieldWandRequest = {
      field: 'title',
      label: 'Title',
      currentValue: 'Old Title',
      context: { lyrics: '[Verse 1]\nYou left your key on the porch' },
    }

    render(
      <FieldWandSheet
        request={request}
        onClose={() => {}}
        onProposeChange={(c) => {
          proposed = c
        }}
        service={svc}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Suggest titles' }))
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Side Door' })).toBeInTheDocument()
    })
    expect(screen.getByRole('radio', { name: 'Porch Light Off' })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Porch Light Off' }))
    await user.click(screen.getByRole('button', { name: 'Review change' }))

    expect(proposed).not.toBeNull()
    expect(proposed!.proposedResult.title).toBe('Porch Light Off')
    expect(proposed!.titleSuggestions).toHaveLength(4)
  })

  it('routes style, exclude, lyrics, and idea wands straight to ReviewChangesSheet', async () => {
    const user = userEvent.setup()
    const cases: Array<{
      field: FieldWandRequest['field']
      label: string
      cta: string
      responseText: string
      check: (change: PendingSongChange) => void
    }> = [
      {
        field: 'style',
        label: 'Style Prompt',
        cta: 'Rewrite style',
        responseText: '90s Memphis rap, gritty blues rock guitar, slow 78 BPM, dry vocal',
        check: (c) =>
          expect(c.proposedResult.stylePrompt).toContain('90s Memphis rap'),
      },
      {
        field: 'exclude',
        label: 'Exclude Styles',
        cta: 'Suggest excludes',
        responseText: 'glossy pop, autotune, hyperpop',
        check: (c) =>
          expect(c.proposedResult.excludeStyles).toBe('glossy pop, autotune, hyperpop'),
      },
      {
        field: 'lyrics',
        label: 'Lyrics',
        cta: 'Rewrite lyrics',
        responseText: '[Verse 1]\nSharper rhyme line here',
        check: (c) =>
          expect(c.proposedResult.lyrics).toBe('[Verse 1]\nSharper rhyme line here'),
      },
      {
        field: 'idea',
        label: 'Song idea',
        cta: 'Sharpen idea',
        responseText: 'Waiting in a parked sedan after a diner shift, arguing without saying goodbye.',
        check: (c) =>
          expect(c.ideaDiff?.after).toContain('parked sedan'),
      },
    ]

    for (const tc of cases) {
      let proposed: PendingSongChange | null = null
      const svc = new FieldWandService(
        fakeClient(JSON.stringify({ summary: 'Updated.', text: tc.responseText })),
      )
      const { unmount } = render(
        <FieldWandSheet
          request={{
            field: tc.field,
            label: tc.label,
            currentValue: 'Original value',
          }}
          onClose={() => {}}
          onProposeChange={(c) => {
            proposed = c
          }}
          service={svc}
        />,
      )
      await user.click(screen.getByRole('button', { name: tc.cta }))
      await waitFor(() => {
        expect(proposed).not.toBeNull()
      })
      tc.check(proposed!)
      unmount()
    }
  })

  it('renders multi-field diffs and selectable title chips in ReviewChangesSheet', async () => {
    const user = userEvent.setup()
    let acceptedTitle = ''

    const multiChange: PendingSongChange = {
      id: 'multi-1',
      label: 'Refine whole song',
      source: 'refine',
      baseResult: {
        title: 'Old Song',
        lyrics: '[Verse 1]\nBright sunlit street',
        stylePrompt: 'upbeat pop, 124 BPM',
        excludeStyles: 'metal',
      },
      proposedResult: {
        title: 'Dim Alley',
        lyrics: '[Verse 1]\nRain on dark brick',
        stylePrompt: 'dark indie blues, slow 76 BPM',
        excludeStyles: 'metal, bright synth pop',
      },
      titleSuggestions: ['Dim Alley', 'Brick & Rain', 'Last Lamp Out'],
      summary: 'Darker, stripped-back pass.',
    }

    render(
      <ReviewChangesSheet
        change={multiChange}
        onAccept={(c) => {
          acceptedTitle = c.proposedResult.title
        }}
        onReject={() => {}}
      />,
    )

    expect(screen.getByText('4 fields')).toBeInTheDocument()
    expect(screen.getByText('Title')).toBeInTheDocument()
    expect(screen.getByText('Lyrics')).toBeInTheDocument()
    expect(screen.getByText('Style Prompt')).toBeInTheDocument()
    expect(screen.getByText('Exclude Styles')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Last Lamp Out' }))
    await user.click(screen.getByRole('button', { name: 'Accept' }))
    expect(acceptedTitle).toBe('Last Lamp Out')
  })

  it('parses and applies upgraded AI Review (Style/Exclude rewrites + Title chips)', async () => {
    const user = userEvent.setup()
    const judged = await new LlmJudge(
      fakeClient(
        JSON.stringify({
          score: 82,
          max_score: 100,
          summary: 'Strong bones with room to sharpen style.',
          strengths: ['Grounded verse detail'],
          fixes: ['Tighten Verse 2 rhyme'],
          style_rewrite: 'gritty indie rock, dry drums, close-mic baritone, 92 BPM',
          exclude_rewrite: 'glossy pop, autotune',
          title_suggestions: ['Porch Light', 'Second Gear', 'Wrong Exit'],
        }),
      ),
    ).judge({
      result: {
        title: 'Old Coat',
        lyrics: '[Verse 1]\nLine',
        stylePrompt: 'rock',
        excludeStyles: '',
      },
    })

    expect(judged.styleRewrite).toContain('gritty indie rock')
    expect(judged.excludeRewrite).toBe('glossy pop, autotune')
    expect(judged.titleSuggestions).toEqual(['Porch Light', 'Second Gear', 'Wrong Exit'])

    const onApplySelection = vi.fn()
    render(
      <EvalPanel
        llmJudge={judged}
        currentStyle="rock"
        currentExclude=""
        onRunJudge={() => {}}
        onApplySelection={onApplySelection}
      />,
    )

    // 1 lyric fix checked by default; Style/Exclude unchecked; Title optional
    expect(screen.getByRole('button', { name: 'Apply selected (1)' })).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: 'Include Style rewrite' }))
    await user.click(screen.getByRole('checkbox', { name: 'Include Exclude rewrite' }))
    await user.click(screen.getByRole('button', { name: 'Second Gear' }))

    expect(screen.getByRole('button', { name: 'Apply selected (4)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Apply selected (4)' }))

    expect(onApplySelection).toHaveBeenCalledWith({
      fixes: ['Tighten Verse 2 rhyme'],
      styleRewrite: 'gritty indie rock, dry drums, close-mic baritone, 92 BPM',
      excludeRewrite: 'glossy pop, autotune',
      pickedTitle: 'Second Gear',
      titleSuggestions: ['Porch Light', 'Second Gear', 'Wrong Exit'],
    })
  })

  it('attaches wand triggers on New, Rescue, and Write tabs and preserves text on Reject', async () => {
    const user = userEvent.setup()
    const spy = vi.spyOn(FieldWandService.prototype, 'run').mockResolvedValue({
      field: 'idea',
      summary: 'Sharpened scene.',
      proposedText: 'Expanded diner scene after a late shift.',
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    // New tab wands
    expect(screen.getByRole('button', { name: 'AI wand for Song idea' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Title hint' })).toBeInTheDocument()

    // Test Reject never overwrites
    const ideaBox = screen.getByLabelText('Song idea')
    await user.type(ideaBox, 'Rough diner note')
    await user.click(screen.getByRole('button', { name: 'AI wand for Song idea' }))
    await user.click(screen.getByRole('button', { name: 'Sharpen idea' }))
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Review Changes' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Reject' }))
    expect(ideaBox).toHaveValue('Rough diner note')

    // Test Accept updates the field
    await user.click(screen.getByRole('button', { name: 'AI wand for Song idea' }))
    await user.click(screen.getByRole('button', { name: 'Sharpen idea' }))
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Review Changes' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Accept' }))
    expect(ideaBox).toHaveValue('Expanded diner scene after a late shift.')

    // Rescue tab wands
    await user.click(screen.getByRole('button', { name: 'Rescue' }))
    expect(screen.getByRole('button', { name: 'AI wand for Rescue title' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Original lyrics' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Original Style' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Original Exclude' })).toBeInTheDocument()

    // Write tab wands
    await user.click(screen.getByRole('button', { name: 'Write' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'AI wand for Working title' })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'AI wand for Target genre / mood' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI wand for Draft lyrics' })).toBeInTheDocument()

    spy.mockRestore()
  })

  it('pushes prior version on Accept of Refine whole song inside Session', async () => {
    const user = userEvent.setup()
    await db.sessions.put({
      id: 'whole-sess-1',
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
      idea: { rawIdea: 'Rainy bus', mode: 'generate' },
      result: {
        title: 'Bus Window',
        lyrics: '[Verse 1]\nBright neon street outside',
        stylePrompt: 'pop rock, 120 BPM',
        excludeStyles: '',
      },
      versions: [],
      tags: [],
    })

    const spy = vi.spyOn(LyricPipeline.prototype, 'refineWholeSong').mockResolvedValue({
      reply: 'Darker, stripped-back arrangement.',
      titleSuggestions: ['Fogged Glass', 'Last Bus Out', 'Wet Curb'],
      proposedResult: {
        title: 'Fogged Glass',
        lyrics: '[Verse 1]\nCold rain on the bus glass',
        stylePrompt: 'stripped indie folk, soft acoustic, 78 BPM',
        excludeStyles: 'glossy pop, heavy drums',
      },
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Bus Window' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Bus Window' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Refine whole song' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Refine whole song' }))
    await user.type(screen.getByLabelText('Whole song direction'), 'Darker and stripped-back')
    await user.click(screen.getByRole('button', { name: 'Review edits' }))

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Review Changes' })).toBeInTheDocument()
    })
    expect(screen.getByText('4 fields')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Wet Curb' }))
    await user.click(screen.getByRole('button', { name: 'Accept' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Wet Curb')
    })
    expect(screen.getByLabelText('Style Prompt')).toHaveValue(
      'stripped indie folk, soft acoustic, 78 BPM',
    )
    expect(screen.getByLabelText('Exclude Styles')).toHaveValue('glossy pop, heavy drums')
    expect(screen.getByRole('button', { name: 'Version history' })).toHaveTextContent('Versions (1)')

    spy.mockRestore()
  })

  it('makes CURRENT editable inside FieldWandSheet, supports lyrics quick-direction chips, and discards edits on Cancel', async () => {
    const user = userEvent.setup()
    const runMock = vi.fn(async () => ({
      field: 'lyrics' as const,
      summary: 'Tightened.',
      proposedText: '[Verse 1]\nRewritten from edited source',
    }))
    const svc = { run: runMock } as unknown as FieldWandService

    const onClose = vi.fn()
    const onProposeChange = vi.fn()
    const onApplyValue = vi.fn()

    const { rerender } = render(
      <FieldWandSheet
        request={{
          field: 'lyrics',
          label: 'Lyrics',
          currentValue: '[Verse 1]\nOriginal draft line',
          onApplyValue,
        }}
        onClose={onClose}
        onProposeChange={onProposeChange}
        service={svc}
      />,
    )

    // Quick-direction chips appear for lyrics mode
    const chip = screen.getByRole('button', { name: 'Tighter rhymes' })
    expect(screen.getByRole('button', { name: 'More specific' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Trim length' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Punchier chorus' })).toBeInTheDocument()

    const currentBox = screen.getByLabelText('Current')
    expect(currentBox).toHaveValue('[Verse 1]\nOriginal draft line')
    await user.clear(currentBox)
    await user.click(currentBox)
    await user.paste('[Verse 1]\nTweaked inside modal')

    // Cancel must discard without calling AI or updating underlying value
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(runMock).not.toHaveBeenCalled()
    expect(onProposeChange).not.toHaveBeenCalled()
    expect(onApplyValue).not.toHaveBeenCalled()

    // Re-open, edit CURRENT, tap quick-direction chip, and submit
    rerender(
      <FieldWandSheet
        request={{
          field: 'lyrics',
          label: 'Lyrics',
          currentValue: '[Verse 1]\nOriginal draft line',
          onApplyValue,
        }}
        onClose={onClose}
        onProposeChange={onProposeChange}
        service={svc}
      />,
    )

    const currentBox2 = screen.getByLabelText('Current')
    await user.clear(currentBox2)
    await user.click(currentBox2)
    await user.paste('[Verse 1]\nTweaked before submit')

    await user.click(chip)
    const dirBox = screen.getByLabelText('Direction (optional)')
    expect(dirBox).toHaveValue(
      'Tighten rhymes and meter across verses and chorus while keeping the core story.',
    )

    await user.click(screen.getByRole('button', { name: 'Rewrite lyrics' }))
    await waitFor(() => {
      expect(runMock).toHaveBeenCalledWith(
        expect.objectContaining({
          field: 'lyrics',
          currentValue: '[Verse 1]\nTweaked before submit',
          instruction:
            'Tighten rhymes and meter across verses and chorus while keeping the core story.',
        }),
      )
    })
    expect(onProposeChange).toHaveBeenCalledTimes(1)
  })
})
