// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { db, getApiKey, getSettings, upsertSession } from '@/db/taglineDb'
import {
  kGoodLyricsFixture as kGoodLyrics,
  kGoodStyleFixture as kGoodStyle,
  kGoodExcludeFixture as kGoodExclude,
} from '@/data/evalFixtures'

describe('App, Settings Hub, Vibe Vault & Parity Flows', () => {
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
    const rescueLyricsBox = screen.getByLabelText(/Original lyrics/i)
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
    expect(screen.getByLabelText(/Original lyrics/i)).toHaveValue(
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
      expect(screen.getByRole('button', { name: 'Save vibe' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Save vibe' }))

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
    expect(screen.getByLabelText(/Original lyrics/i)).toHaveValue(
      '[Verse 1]\nCold coffee by the window glass and ferry horns outside',
    )
    expect(screen.getByLabelText('Original Style (optional)')).toHaveValue(
      'indie folk, overcast',
    )
  })

  it('adds session tags and logs Suno takes inside Session', async () => {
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
      },
      tags: [],
      takes: [],
    })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Freight Line' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Freight Line' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Add tag')).toBeInTheDocument()
    })
    await user.type(screen.getByLabelText('Add tag'), 'acoustic{Enter}')
    expect(screen.getByRole('button', { name: 'Remove tag acoustic' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Log take' }))
    await user.type(screen.getByLabelText('Take label'), 'v2 softer drums')
    await user.type(screen.getByLabelText('Suno take URL'), 'https://suno.com/song/abc123')
    await user.click(screen.getByRole('button', { name: 'Save take' }))

    expect(screen.getByText('v2 softer drums')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Link/i })).toHaveAttribute(
      'href',
      'https://suno.com/song/abc123',
    )
  })
})
