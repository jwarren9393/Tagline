// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { db, getApiKey, getSettings } from '@/db/taglineDb'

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
})
