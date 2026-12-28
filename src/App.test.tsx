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

describe('App & SettingsScreen', () => {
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

  it('renders the Tagline home screen with Settings link', () => {
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Tagline' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /settings/i })).toHaveAttribute('href', '/settings')
  })

  it('saves API key, toggles billing endpoint, and enables Split-Model Mode', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <App />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()

    const keyInput = screen.getByLabelText('NanoGPT API key')
    await user.type(keyInput, 'sk-local-test')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(async () => {
      expect(await getApiKey()).toBe('sk-local-test')
    })

    const subToggle = screen.getByRole('switch', { name: 'Use Subscription endpoint' })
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
    expect(screen.getByLabelText(/Fast model/i)).toBeInTheDocument()
  })

  it('keeps New Song and Lyric Rescue drafts isolated when opening a session from History', async () => {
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

    // Enter a New Song draft
    const newIdeaBox = screen.getByLabelText(/Core idea/i)
    await user.type(newIdeaBox, 'My active new song draft')

    // Switch to Lyric Rescue and enter a Rescue draft
    await user.click(screen.getByRole('button', { name: 'Lyric Rescue' }))
    const rescueLyricsBox = screen.getByLabelText(/Lyrics to rescue/i)
    await user.click(rescueLyricsBox)
    await user.paste('[Verse 1] My active rescue paste that should stay safe here')

    // Navigate to History and open the saved session
    await user.click(screen.getByRole('link', { name: /history/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saved Midnight Song' })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Saved Midnight Song' }))

    // Should now be on Session tab showing the saved session
    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Saved Midnight Song')
    })

    // Switch back to New Song — draft must be intact
    await user.click(screen.getByRole('button', { name: 'New Song' }))
    expect(screen.getByLabelText(/Core idea/i)).toHaveValue('My active new song draft')

    // Switch back to Lyric Rescue — draft must be intact
    await user.click(screen.getByRole('button', { name: 'Lyric Rescue' }))
    expect(screen.getByLabelText(/Lyrics to rescue/i)).toHaveValue(
      '[Verse 1] My active rescue paste that should stay safe here',
    )
  })
})
