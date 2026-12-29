import { useEffect } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { UpdateBanner } from '@/components/UpdateBanner'
import { flushPendingWorkspaceWrites } from '@/services/workspaceState'

export const UPDATE_CHECK_COOLDOWN_MS = 15_000
export const UPDATE_CHECK_INTERVAL_MS = 60_000

export type UpdateCheckOutcome = 'up-to-date' | 'update-ready' | 'unavailable'

let activeRegistration: ServiceWorkerRegistration | null = null
let lastUpdateCheckAt = 0
let updateReady = false
const listeners = new Set<() => void>()

function notifyListeners(): void {
  for (const listener of listeners) {
    listener()
  }
}

export function isPwaUpdateReady(): boolean {
  return updateReady
}

export function subscribePwaUpdateReady(listener: (ready: boolean) => void): () => void {
  const cb = () => listener(updateReady)
  listeners.add(cb)
  listener(updateReady)
  return () => {
    listeners.delete(cb)
  }
}

export async function checkForAppUpdate(options?: {
  force?: boolean
}): Promise<UpdateCheckOutcome> {
  if (updateReady) return 'update-ready'

  const registration = activeRegistration
  if (!registration || typeof registration.update !== 'function') {
    return 'unavailable'
  }

  const now = Date.now()
  if (
    !options?.force &&
    lastUpdateCheckAt > 0 &&
    now - lastUpdateCheckAt < UPDATE_CHECK_COOLDOWN_MS
  ) {
    return updateReady || Boolean(registration.waiting) ? 'update-ready' : 'up-to-date'
  }

  lastUpdateCheckAt = now
  try {
    await registration.update()
  } catch {
    return 'unavailable'
  }

  const readyNow = updateReady || Boolean(registration.waiting)
  if (readyNow && !updateReady) {
    updateReady = true
    notifyListeners()
  }
  return readyNow ? 'update-ready' : 'up-to-date'
}

export function __resetPwaUpdateHostForTests(): void {
  activeRegistration = null
  lastUpdateCheckAt = 0
  updateReady = false
  listeners.clear()
}

export interface PwaUpdateHostProps {
  suppressed?: boolean
}

export function PwaUpdateHost({ suppressed = false }: PwaUpdateHostProps) {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (registration && typeof registration.update === 'function') {
        activeRegistration = registration
        if (registration.waiting) {
          updateReady = true
          notifyListeners()
        }
      }
    },
  })

  useEffect(() => {
    if (updateReady !== needRefresh) {
      updateReady = needRefresh
      notifyListeners()
    }
  }, [needRefresh])

  useEffect(() => {
    let intervalId: number | null = null

    const stopInterval = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId)
        intervalId = null
      }
    }

    const startIntervalIfVisible = () => {
      stopInterval()
      if (document.visibilityState === 'visible') {
        intervalId = window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void checkForAppUpdate()
          }
        }, UPDATE_CHECK_INTERVAL_MS)
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkForAppUpdate()
        startIntervalIfVisible()
      } else {
        stopInterval()
      }
    }

    const onFocus = () => {
      void checkForAppUpdate()
    }

    const onOnline = () => {
      void checkForAppUpdate()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    startIntervalIfVisible()

    return () => {
      stopInterval()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      activeRegistration = null
    }
  }, [])

  return (
    <UpdateBanner
      visible={needRefresh}
      suppressed={suppressed}
      onRestart={() => {
        flushPendingWorkspaceWrites()
        void updateServiceWorker(true)
      }}
      onDismiss={() => setNeedRefresh(false)}
    />
  )
}
