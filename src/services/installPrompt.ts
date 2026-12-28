export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

type Listener = (canInstall: boolean) => void

let deferredPrompt: BeforeInstallPromptEvent | null = null
let captured = false
const listeners = new Set<Listener>()

function notify(): void {
  const ready = deferredPrompt !== null
  for (const listener of listeners) {
    listener(ready)
  }
}

/**
 * Registers `beforeinstallprompt` and `appinstalled` listeners once early in app boot.
 */
export function captureInstallPrompt(): void {
  if (captured || typeof window === 'undefined') return
  captured = true

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    notify()
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    notify()
  })
}

export function canPromptInstall(): boolean {
  return deferredPrompt !== null
}

export function subscribeInstallPrompt(listener: Listener): () => void {
  listeners.add(listener)
  listener(deferredPrompt !== null)
  return () => {
    listeners.delete(listener)
  }
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable'
  const promptEvent = deferredPrompt
  deferredPrompt = null
  notify()
  await promptEvent.prompt()
  const { outcome } = await promptEvent.userChoice
  return outcome
}

/** Test helper to reset module state cleanly. */
export function __resetInstallPromptForTests(): void {
  deferredPrompt = null
  captured = false
  listeners.clear()
}
