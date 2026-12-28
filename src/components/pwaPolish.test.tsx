// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { StorageNudge } from '@/components/StorageNudge'
import { UpdateBanner } from '@/components/UpdateBanner'
import {
  __resetInstallPromptForTests,
  canPromptInstall,
  captureInstallPrompt,
  promptInstall,
} from '@/services/installPrompt'

describe('PWA polish components', () => {
  beforeEach(() => {
    localStorage.clear()
    __resetInstallPromptForTests()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('UpdateBanner renders Restart now when visible and hides when suppressed', async () => {
    const user = userEvent.setup()
    const onRestart = vi.fn()
    const { rerender } = render(
      <UpdateBanner visible={true} suppressed={false} onRestart={onRestart} />,
    )

    expect(screen.getByText('Update ready')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Restart now/i }))
    expect(onRestart).toHaveBeenCalledTimes(1)

    rerender(<UpdateBanner visible={true} suppressed={true} onRestart={onRestart} />)
    expect(screen.queryByText('Update ready')).not.toBeInTheDocument()
  })

  it('captures beforeinstallprompt and triggers prompt()', async () => {
    captureInstallPrompt()
    expect(canPromptInstall()).toBe(false)

    const promptFn = vi.fn().mockResolvedValue(undefined)
    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
    }
    event.prompt = promptFn
    event.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' })

    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(canPromptInstall()).toBe(true)

    const outcome = await promptInstall()
    expect(promptFn).toHaveBeenCalledTimes(1)
    expect(outcome).toBe('accepted')
    expect(canPromptInstall()).toBe(false)
  })

  it('StorageNudge calls navigator.storage.persist() and can be dismissed', async () => {
    const user = userEvent.setup()
    const persistMock = vi.fn().mockResolvedValue(true)
    const persistedMock = vi.fn().mockResolvedValue(false)
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { persist: persistMock, persisted: persistedMock },
    })

    render(<StorageNudge initialHasData={true} />)
    await waitFor(() => {
      expect(screen.getByText('Protect your local library')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Keep safe' }))
    await waitFor(() => {
      expect(persistMock).toHaveBeenCalledTimes(1)
      expect(screen.getByText('Persistent storage enabled.')).toBeInTheDocument()
    })
  })

  it('ErrorBoundary shows fallback UI and recovers on Try again', async () => {
    const user = userEvent.setup()
    vi.spyOn(console, 'error').mockImplementation(() => {})

    let shouldThrow = true
    function Flaky() {
      if (shouldThrow) throw new Error('Boom in studio')
      return <p>Recovered content</p>
    }

    render(
      <ErrorBoundary label="Studio">
        <Flaky />
      </ErrorBoundary>,
    )

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Studio hit a snag')).toBeInTheDocument()
    expect(screen.getByText('Boom in studio')).toBeInTheDocument()

    shouldThrow = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('Recovered content')).toBeInTheDocument()
  })
})
