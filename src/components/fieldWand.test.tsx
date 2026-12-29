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
  parseFieldWandResponse,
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
        responseText: 'glossy pop, cliché metaphors, explicit lyrics, autotune, hyperpop',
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
      sourceReviewId: expect.any(String),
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

    await user.click(screen.getByRole('link', { name: 'History' }))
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
    expect(screen.getByRole('button', { name: 'Version history' })).toHaveTextContent('Versions (2)')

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

    // Quick-direction chips appear for lyrics mode (including Humanize voice)
    const humanizeChip = screen.getByRole('button', { name: 'Humanize voice' })
    expect(humanizeChip).toBeInTheDocument()
    const chip = screen.getByRole('button', { name: 'Tighter rhymes' })
    expect(screen.getByRole('button', { name: 'More specific' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Trim length' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Punchier chorus' })).toBeInTheDocument()

    // Tapping Humanize voice sets spoken-phrasing / anti-I+verb direction
    await user.click(humanizeChip)
    expect(screen.getByLabelText('Direction (optional)')).toHaveValue(
      'Rewrite stiff or polite AI-English and repetitive "I + verb" chains into natural spoken phrasing with authentic contractions and cadence, while protecting hooks and quoted raw lines.',
    )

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

  it('renders ReviewChangesSheet lyrics By section with collapsed unchanged sections, Changes block, and Full lyrics toggle', async () => {
    const user = userEvent.setup()

    const change: PendingSongChange = {
      id: 'sec-diff-1',
      label: 'Lyrics wand edit',
      source: 'refine',
      baseResult: {
        title: 'Porch Light',
        lyrics: `[Verse 1]\nOld vague opener\nKept line one\n\n[Verse 2]\nSteady unchanged verse\n\n[Chorus]\nSing it loud`,
        stylePrompt: 'indie folk',
        excludeStyles: '',
      },
      proposedResult: {
        title: 'Porch Light',
        lyrics: `[Verse 1]\nCold screen door slams\nKept line one\n\n[Verse 2]\nSteady unchanged verse\n\n[Chorus]\nSing it loud`,
        stylePrompt: 'indie folk',
        excludeStyles: '',
      },
    }

    render(
      <ReviewChangesSheet
        change={change}
        onAccept={() => {}}
        onReject={() => {}}
      />,
    )

    // Default mode is By section
    expect(screen.getByRole('button', { name: 'By section' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Unchanged sections are collapsed one-line rows
    const v2Row = screen.getByRole('button', { name: /Verse 2 — unchanged/i })
    expect(v2Row).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Steady unchanged verse')).not.toBeInTheDocument()

    // Tapping unchanged row expands its content
    await user.click(v2Row)
    expect(v2Row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Steady unchanged verse')).toBeInTheDocument()

    // Changed section shows compact Changes in this section block + old/new lines
    expect(screen.getByText('Changes in this section')).toBeInTheDocument()
    expect(screen.getByText('Old vague opener')).toBeInTheDocument()
    expect(screen.getAllByText(/Cold screen door slams/).length).toBeGreaterThanOrEqual(2)

    // Switch to Full lyrics view
    await user.click(screen.getByRole('button', { name: 'Full lyrics' }))
    expect(screen.getByRole('button', { name: 'Full lyrics' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.queryByText('Changes in this section')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Full proposed lyrics')).toHaveTextContent(
      'Cold screen door slams',
    )
  })

  it('shows stale banner and unchecks boxes after Accept on AI Review, and expands Past reviews (N)', async () => {
    const user = userEvent.setup()

    render(
      <EvalPanel
        llmJudge={{
          score: 84,
          maxScore: 100,
          summary: 'Fresh pass after edit.',
          strengths: ['Crisper chorus'],
          fixes: ['Trim bridge'],
          styleRewrite: 'indie rock, dry drums',
          excludeRewrite: 'glossy pop',
          ranAt: '2026-12-29T08:30:00.000Z',
          appliedAt: '2026-12-29T08:35:00.000Z',
        }}
        reviewHistory={[
          {
            score: 72,
            maxScore: 100,
            summary: 'Older critique before chorus tweak.',
            strengths: ['Good title'],
            fixes: ['Sharpen verse 1'],
            ranAt: '2026-12-29T07:00:00.000Z',
          },
        ]}
        currentStyle="rock"
        currentExclude=""
        onRunJudge={() => {}}
        onApplySelection={() => {}}
      />,
    )

    // Stale banner visible & all checkboxes unchecked
    expect(
      screen.getByText('Applied — these notes are from before your last edit'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply selected (0)' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: /Trim bridge/i })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Include Style rewrite' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Include Exclude rewrite' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Re-run AI Review' })).toBeInTheDocument()

    // Past reviews accordion starts collapsed
    const pastToggle = screen.getByRole('button', { name: /Past reviews \(1\)/i })
    expect(pastToggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(pastToggle)
    expect(pastToggle).toHaveAttribute('aria-expanded', 'true')
    const itemBtn = screen.getByRole('button', { name: /72\/100/i })
    await user.click(itemBtn)
    expect(screen.getByText('Older critique before chorus tweak.')).toBeInTheDocument()
  })

  it('archives prior AI Review into Past reviews, labels AI Review edits as Current, and avoids duplicate Before restore on version switch', async () => {
    const user = userEvent.setup()
    await db.sessions.put({
      id: 'rev-hist-1',
      createdAt: '2026-12-29T01:00:00.000Z',
      updatedAt: '2026-12-29T01:00:00.000Z',
      idea: { rawIdea: 'Late train', mode: 'rescue', isDirectPaste: true },
      result: {
        title: 'Last Train',
        lyrics: '[Verse 1]\nOriginal line',
        stylePrompt: 'folk',
        excludeStyles: '',
        llmJudge: {
          score: 70,
          maxScore: 100,
          summary: 'Initial review.',
          strengths: ['Warm tone'],
          fixes: ['Sharpen line one'],
          ranAt: '2026-12-29T01:10:00.000Z',
        },
      },
      versions: [
        {
          id: 'v-init',
          label: 'Original paste',
          createdAt: '2026-12-29T01:00:00.000Z',
          title: 'Last Train',
          lyrics: '[Verse 1]\nOriginal line',
          stylePrompt: 'folk',
          excludeStyles: '',
          source: 'edit',
        },
      ],
      tags: [],
    })

    const judgeSpy = vi.spyOn(LlmJudge.prototype, 'judge').mockResolvedValue({
      id: 'rev-v1-second',
      score: 86,
      maxScore: 100,
      label: 'AI Review 86%',
      summary: 'Second review.',
      strengths: ['Tighter imagery'],
      fixes: ['Swap final rhyme'],
      styleRewrite: 'warm indie folk, brushed snare',
      ranAt: '2026-12-29T02:00:00.000Z',
      reviewedAt: '2026-12-29T02:00:00.000Z',
      toDisplayNotes: () => 'Second review.',
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('link', { name: 'History' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Last Train' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Last Train' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Re-run AI Review' })).toBeInTheDocument()
    })

    // Re-running AI Review archives the first review into Past reviews (1) without duplicating active review
    await user.click(screen.getByRole('button', { name: 'Re-run AI Review' }))
    await waitFor(() => {
      expect(screen.getByText('Second review.')).toBeInTheDocument()
    })
    expect(screen.getByText('86%')).toBeInTheDocument()
    expect(screen.getByText(/v1 · /)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Past reviews \(1\)/i })).toBeInTheDocument()

    // Uncheck lyric fix, select Style rewrite only, and apply -> direct ReviewChangesSheet
    await user.click(screen.getByRole('checkbox', { name: /Swap final rhyme/i }))
    await user.click(screen.getByRole('checkbox', { name: 'Include Style rewrite' }))
    await user.click(screen.getByRole('button', { name: 'Apply selected (1)' }))
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Review Changes' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Accept' }))

    // Newly created v2 starts cleanly ready for a fresh AI Review while v1's reviews live in Past reviews
    await waitFor(() => {
      expect(screen.getByText(/No AI Review for/i)).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Run AI Review' })).toBeInTheDocument()
    const pastToggle = screen.getByRole('button', { name: /Past reviews \(2\)/i })
    await user.click(pastToggle)
    expect(
      screen.getByRole('button', { name: /86\/100 · v1 \(Original paste\)/i }),
    ).toBeInTheDocument()

    // Versions popover has v1 (with 86 score badge) + v2 AI Review edits (Style) with Current badge
    const versionsBtn = screen.getByRole('button', { name: 'Version history' })
    expect(versionsBtn).toHaveTextContent('Versions (2)')
    await user.click(versionsBtn)
    expect(screen.getByRole('menuitem', { name: /v1 · Original paste.*86/i })).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: /v2 · AI Review edits \(Style\).*Current/i }),
    ).toBeInTheDocument()

    // Switching back to v1 shows v1's bound review (with Applied banner) and deduplicates Past reviews back to 1
    await user.click(screen.getByRole('menuitem', { name: /v1 · Original paste/i }))
    expect(screen.getByRole('button', { name: 'Version history' })).toHaveTextContent('Versions (2)')
    await waitFor(() => {
      expect(
        screen.getByText('Applied — these notes are from before your last edit'),
      ).toBeInTheDocument()
    })
    expect(screen.getByText('Second review.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Past reviews \(1\)/i })).toBeInTheDocument()

    // Stored v2 version carries sourceReviewId from v1's review
    const stored = await db.sessions.get('rev-hist-1')
    expect(stored?.versions?.[1]?.sourceReviewId).toBe('rev-v1-second')

    judgeSpy.mockRestore()
  })

  it('shows section-level diff summaries and review score badges on sequential Versions (N) rows', async () => {
    const user = userEvent.setup()
    await db.sessions.put({
      id: 'ver-diff-1',
      createdAt: '2026-12-29T01:00:00.000Z',
      updatedAt: '2026-12-29T03:00:00.000Z',
      idea: { rawIdea: 'Highway', mode: 'generate' },
      result: {
        title: 'Gravel Road',
        lyrics: '[Verse 1]\nNew V1 line\n\n[Pre-Chorus]\nNew pre line\n\n[Chorus]\nUpdated hook\n\n[Verse 2]\nNew V2 line',
        stylePrompt: 'indie folk, dry vocal',
        excludeStyles: '',
        llmJudge: null,
      },
      reviewHistory: [
        {
          id: 'rev-v2',
          score: 78,
          maxScore: 100,
          summary: 'V2 critique.',
          strengths: ['Good hook'],
          fixes: ['Tighten V1'],
          ranAt: '2026-12-29T02:15:00.000Z',
          reviewedAt: '2026-12-29T02:15:00.000Z',
          reviewedVersionId: 'ver-2',
          reviewedVersionLabel: 'AI Review edits',
        },
      ],
      versions: [
        {
          id: 'ver-1',
          label: 'Initial Draft',
          createdAt: '2026-12-29T01:00:00.000Z',
          title: 'Gravel Road',
          lyrics: '[Verse 1]\nOld V1 line\n\n[Pre-Chorus]\nOld pre line\n\n[Chorus]\nOld hook\n\n[Verse 2]\nOld V2 line',
          stylePrompt: 'indie folk, dry vocal',
          excludeStyles: '',
          source: 'initial',
        },
        {
          id: 'ver-2',
          label: 'AI Review edits',
          createdAt: '2026-12-29T02:00:00.000Z',
          title: 'Gravel Road',
          lyrics: '[Verse 1]\nOld V1 line\n\n[Pre-Chorus]\nOld pre line\n\n[Chorus]\nUpdated hook\n\n[Verse 2]\nMid V2 line',
          stylePrompt: 'indie folk, dry vocal',
          excludeStyles: '',
          source: 'refine',
        },
        {
          id: 'ver-3',
          label: 'AI Review edits',
          createdAt: '2026-12-29T03:00:00.000Z',
          title: 'Gravel Road',
          lyrics: '[Verse 1]\nNew V1 line\n\n[Pre-Chorus]\nNew pre line\n\n[Chorus]\nUpdated hook\n\n[Verse 2]\nNew V2 line',
          stylePrompt: 'indie folk, dry vocal',
          excludeStyles: '',
          source: 'refine',
          sourceReviewId: 'rev-v2',
        },
      ],
      tags: [],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('link', { name: 'History' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Gravel Road' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Gravel Road' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Version history' })).toHaveTextContent('Versions (3)')
    })

    await user.click(screen.getByRole('button', { name: 'Version history' }))
    expect(screen.getByRole('menuitem', { name: /v1 · Initial Draft/i })).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: /v2 · AI Review edits \(Chorus, V2\).*78/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: /v3 · AI Review edits \(V1, Pre-Chorus, V2\).*Current/i }),
    ).toBeInTheDocument()
  })

  it('extracts malformed lyrics wand JSON with literal newlines, escaped quotes, and trailing "} without leaking raw JSON', async () => {
    const malformedPayload = `{
  "summary": "Tightened cadence and swapped stiff phrasing for spoken voice.",
  "text": "[Intro]
You said \\"call me when you land\\"
I didn't pick up

[Chorus]
Still parked by the curb\\nEngine cooling off
[End]"}`

    const parsed = parseFieldWandResponse(malformedPayload, 'lyrics')
    expect(parsed.summary).toBe(
      'Tightened cadence and swapped stiff phrasing for spoken voice.',
    )
    expect(parsed.proposedText).toBeDefined()
    expect(parsed.proposedText!.startsWith('[Intro]')).toBe(true)
    expect(parsed.proposedText!.endsWith('[End]')).toBe(true)
    expect(parsed.proposedText).toContain('You said "call me when you land"')
    expect(parsed.proposedText).toContain('Still parked by the curb\nEngine cooling off')
    expect(parsed.proposedText).not.toContain('{')
    expect(parsed.proposedText).not.toContain('}')
    expect(parsed.proposedText).not.toContain('"summary"')
    expect(parsed.proposedText).not.toContain('\\"')
    expect(parsed.proposedText).not.toContain('\\n')

    // Also verify fenced output with prose and unescaped inner quotes still extracts cleanly via FieldWandService
    const fencedMalformed = `Here is the rewrite:
\`\`\`json
{
  "summary": "Sharper chorus.",
  "text": "[Intro]
He said "wait right there"
[End]"
}
\`\`\`
Hope that helps!`

    const svc = new FieldWandService(fakeClient(fencedMalformed))
    const serviceResult = await svc.run({
      field: 'lyrics',
      currentValue: '[Intro]\nOld line\n[End]',
    })
    expect(serviceResult.summary).toBe('Sharper chorus.')
    expect(serviceResult.proposedText).toBe('[Intro]\nHe said "wait right there"\n[End]')

    // Never fall back to returning a raw JSON wrapper if extraction is impossible
    expect(() =>
      parseFieldWandResponse('{ "summary": "Broken payload without text" }', 'lyrics'),
    ).toThrow(/Could not extract lyrics text/i)
  })
})
