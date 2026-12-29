// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let mockNeedRefresh = false
let mockSetNeedRefresh = vi.fn()
let mockUpdateServiceWorker = vi.fn()
let capturedOnRegisteredSW:
  | ((swUrl: string, registration: ServiceWorkerRegistration | undefined) => void)
  | undefined

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: (options?: {
    onRegisteredSW?: (
      swUrl: string,
      registration: ServiceWorkerRegistration | undefined,
    ) => void
  }) => {
    capturedOnRegisteredSW = options?.onRegisteredSW
    return {
      needRefresh: [mockNeedRefresh, mockSetNeedRefresh],
      offlineReady: [false, vi.fn()],
      updateServiceWorker: mockUpdateServiceWorker,
    }
  },
}))

import {
  PwaUpdateHost,
  UPDATE_CHECK_COOLDOWN_MS,
  UPDATE_CHECK_INTERVAL_MS,
  __resetPwaUpdateHostForTests,
} from '@/components/PwaUpdateHost'
import { SettingsScreen } from '@/screens/SettingsScreen'

function makeMockRegistration(updateFn = vi.fn().mockResolvedValue(undefined)) {
  return {
    waiting: null,
    update: updateFn,
  } as unknown as ServiceWorkerRegistration
}

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  })
}

describe('PwaUpdateHost & manual update check', () => {
  beforeEach(() => {
    mockNeedRefresh = false
    mockSetNeedRefresh = vi.fn()
    mockUpdateServiceWorker = vi.fn()
    capturedOnRegisteredSW = undefined
    __resetPwaUpdateHostForTests()
    setVisibilityState('visible')
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('calls registration.update() on visibilitychange, focus, online, and visible interval with cooldown & cleanup', async () => {
    vi.useFakeTimers()
    const updateMock = vi.fn().mockResolvedValue(undefined)
    const reg = makeMockRegistration(updateMock)

    const { unmount } = render(<PwaUpdateHost />)
    expect(capturedOnRegisteredSW).toBeDefined()
    capturedOnRegisteredSW!('/sw.js', reg)

    // visibilitychange -> visible triggers check
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(updateMock).toHaveBeenCalledTimes(1)

    // Immediate focus within cooldown is suppressed
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(updateMock).toHaveBeenCalledTimes(1)

    // After cooldown expires, focus triggers check
    await act(async () => {
      vi.advanceTimersByTime(UPDATE_CHECK_COOLDOWN_MS + 100)
      window.dispatchEvent(new Event('focus'))
    })
    expect(updateMock).toHaveBeenCalledTimes(2)

    // After cooldown expires, online triggers check
    await act(async () => {
      vi.advanceTimersByTime(UPDATE_CHECK_COOLDOWN_MS + 100)
      window.dispatchEvent(new Event('online'))
    })
    expect(updateMock).toHaveBeenCalledTimes(3)

    // Interval fires when visible
    await act(async () => {
      vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS)
    })
    expect(updateMock).toHaveBeenCalledTimes(4)

    // Hidden pauses interval
    setVisibilityState('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS * 2)
    })
    expect(updateMock).toHaveBeenCalledTimes(4)

    // Becoming visible again resumes checks
    setVisibilityState('visible')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(updateMock).toHaveBeenCalledTimes(5)

    // Cleanup on unmount stops listeners and interval
    unmount()
    await act(async () => {
      vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS * 2)
      window.dispatchEvent(new Event('focus'))
      window.dispatchEvent(new Event('online'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(updateMock).toHaveBeenCalledTimes(5)
  })

  it('SettingsScreen Check for updates reports Up to date and Update ready', async () => {
    const user = userEvent.setup()
    const updateMock = vi.fn().mockResolvedValue(undefined)
    const reg = makeMockRegistration(updateMock)

    render(
      <MemoryRouter>
        <SettingsScreen />
        <PwaUpdateHost />
      </MemoryRouter>,
    )
    capturedOnRegisteredSW!('/sw.js', reg)

    await user.click(screen.getByRole('button', { name: /Check for updates/i }))
    await waitFor(() => {
      expect(screen.getByText('Up to date')).toBeInTheDocument()
    })
    expect(updateMock).toHaveBeenCalledTimes(1)

    // Simulate waiting worker found on next check
    updateMock.mockImplementationOnce(async () => {
      Object.defineProperty(reg, 'waiting', { configurable: true, value: {} })
    })
    await user.click(screen.getByRole('button', { name: /Check for updates/i }))
    await waitFor(() => {
      expect(screen.getByText('Update ready')).toBeInTheDocument()
    })
  })
})
