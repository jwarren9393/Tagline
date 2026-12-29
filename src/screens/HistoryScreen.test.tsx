// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db, upsertSession } from '@/db/taglineDb'
import {
  HistoryScreen,
  formatHistoryTimestamp,
  getLyricPreview,
  getShortModelName,
} from '@/screens/HistoryScreen'
import type { GenerationSession } from '@/types/tagline'

function makeLocalIso(hour: number, minute: number, dayOffset = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + dayOffset)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

describe('HistoryScreen clarity & A/B run comparison', () => {
  beforeEach(async () => {
    await db.sessions.clear()
  })

  afterEach(() => {
    cleanup()
  })

  it('formats same-day timestamps with Today + time and older dates with month/day + time', () => {
    const now = new Date(2026, 11, 29, 12, 0, 0)
    const sameDay = new Date(2026, 11, 29, 5, 14, 0)
    const earlierDay = new Date(2026, 11, 27, 21, 5, 0)

    const todayLabel = formatHistoryTimestamp(sameDay.toISOString(), now)
    expect(todayLabel).toMatch(/^Today · 5:14/)

    const earlierLabel = formatHistoryTimestamp(earlierDay.toISOString(), now)
    expect(earlierLabel).toMatch(/Dec 27 · 9:05/)
  })

  it('extracts short model names and skips [Section] headers in lyric previews', () => {
    expect(getShortModelName('zhipu/glm-5.3')).toBe('glm-5.3')
    expect(getShortModelName('moonshot/kimi-k3.1-pro-abliterated')).toBe(
      'kimi-k3.1-pro-abliterated',
    )
    expect(getShortModelName('')).toBe('')

    const withLyrics: GenerationSession = {
      id: 'p1',
      createdAt: makeLocalIso(5, 14),
      updatedAt: makeLocalIso(5, 14),
      idea: { rawIdea: 'Identical prompt text for A/B runs', mode: 'generate' },
      result: {
        title: 'Same Title',
        lyrics: '\n[Verse 1]\n\nFirst sung line here\nSecond sung line here\nThird line',
        stylePrompt: 'folk ballad',
        excludeStyles: '',
      },
    }
    expect(getLyricPreview(withLyrics)).toBe('First sung line here / Second sung line here')

    const emptyLyrics: GenerationSession = {
      ...withLyrics,
      result: { ...withLyrics.result, lyrics: '[Verse 1]\n\n[Chorus]\n' },
    }
    expect(getLyricPreview(emptyLyrics)).toBe('Identical prompt text for A/B runs')
  })

  it('distinguishes same-day A/B runs with time, lyric snippet, model/BPM/version pills, and labeled Ready/Review badges', async () => {
    const runATime = makeLocalIso(5, 14)
    const runBTime = makeLocalIso(8, 42)

    await upsertSession({
      id: 'ab-run-a',
      createdAt: runATime,
      updatedAt: runATime,
      draftingModel: 'zhipu/glm-5.3',
      idea: {
        rawIdea: 'Same breakup ballad prompt',
        mode: 'generate',
        targetBpm: 64,
      },
      result: {
        title: 'Porchlight',
        lyrics: '[Verse 1]\nYour boots still sit beside the door\nI left the porchlight burning low',
        stylePrompt: 'slow country ballad, 64 BPM, warm acoustic guitar',
        excludeStyles: 'trap, edm',
        llmJudge: {
          score: 78,
          maxScore: 100,
          summary: 'Solid draft.',
          strengths: ['Warm voice'],
          fixes: ['Tighten bridge'],
          ranAt: runATime,
        },
      },
      evalSummary: {
        score: 93,
        maxScore: 100,
        checks: [],
        ranAt: runATime,
      },
      versions: [
        {
          id: 'v1',
          label: 'Initial Draft',
          createdAt: runATime,
          title: 'Porchlight',
          lyrics: 'v1',
          stylePrompt: '',
          excludeStyles: '',
        },
        {
          id: 'v2',
          label: 'Lyrics wand edit',
          createdAt: runATime,
          title: 'Porchlight',
          lyrics: 'v2',
          stylePrompt: '',
          excludeStyles: '',
        },
        {
          id: 'v3',
          label: 'AI Review edits',
          createdAt: runATime,
          title: 'Porchlight',
          lyrics: 'v3',
          stylePrompt: '',
          excludeStyles: '',
        },
      ],
      tags: ['ballad'],
    })

    await upsertSession({
      id: 'ab-run-b',
      createdAt: runBTime,
      updatedAt: runBTime,
      draftingModel: 'moonshot/kimi-k3.1-pro-abliterated',
      idea: {
        rawIdea: 'Same breakup ballad prompt',
        mode: 'rescue',
        targetBpm: 72,
        rescue: { lyrics: 'original draft' },
      },
      result: {
        title: 'Porchlight',
        lyrics: '[Intro]\n[Verse 1]\nNo more begging at your gate\nI packed the truck at quarter past eight',
        stylePrompt: 'spare folk ballad, 72 BPM',
        excludeStyles: '',
      },
      evalSummary: {
        score: 81,
        maxScore: 100,
        checks: [],
        ranAt: runBTime,
      },
      versions: [
        {
          id: 'v1',
          label: 'Initial Rescue',
          createdAt: runBTime,
          title: 'Porchlight',
          lyrics: 'v1',
          stylePrompt: '',
          excludeStyles: '',
        },
      ],
      tags: ['rescue'],
    })

    render(
      <MemoryRouter>
        <HistoryScreen onOpenSession={() => {}} onReusePrompt={() => {}} />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Porchlight' })).toHaveLength(2)
    })

    // Distinct same-day date + time labels
    expect(screen.getByText(/^Today · 5:14/)).toBeInTheDocument()
    expect(screen.getByText(/^Today · 8:42/)).toBeInTheDocument()

    // Lyric snippets instead of identical Song idea text
    expect(
      screen.getByText('Your boots still sit beside the door / I left the porchlight burning low'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('No more begging at your gate / I packed the truck at quarter past eight'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Same breakup ballad prompt')).not.toBeInTheDocument()

    // Metadata pills: model short names, mode, BPM, version count, tags
    const list = screen.getByRole('list')
    const inList = within(list)
    expect(inList.getByText('glm-5.3')).toBeInTheDocument()
    expect(inList.getByText('kimi-k3.1-pro-abliterated')).toBeInTheDocument()
    expect(inList.getByText('generate')).toBeInTheDocument()
    expect(inList.getByText('rescue')).toBeInTheDocument()
    expect(inList.getByText('64 BPM')).toBeInTheDocument()
    expect(inList.getByText('72 BPM')).toBeInTheDocument()
    expect(inList.getByText('v3')).toBeInTheDocument()
    expect(inList.queryByText('v1')).not.toBeInTheDocument()
    expect(inList.getByText('#ballad')).toBeInTheDocument()

    // Labeled Ready score badges + optional Review companion chip
    const ready93 = screen.getByText('Ready 93%')
    expect(ready93).toHaveAttribute('title', 'Local Suno-readiness score')
    expect(screen.getByText('Ready 81%')).toHaveAttribute('title', 'Local Suno-readiness score')
    expect(screen.getByText('Review 78')).toHaveAttribute('title', 'AI Review score')
  })
})
