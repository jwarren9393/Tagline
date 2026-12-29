import { genreById } from '@/data/genreTemplates'
import { isVoiceRegister } from '@/data/voiceRegisters'
import type {
  GenerationSession,
  InspirationDna,
  SongIdea,
} from '@/types/tagline'

export type StudioTab = 'new' | 'rescue' | 'songwriting' | 'session'

export type ActiveSessionRef =
  | { kind: 'saved'; sessionId: string }
  | { kind: 'blank'; session: GenerationSession }

export const WORKSPACE_STATE_KEYS = {
  activeTab: 'tagline.ws.v1.activeTab',
  newIdea: 'tagline.ws.v1.newIdea',
  rescueIdea: 'tagline.ws.v1.rescueIdea',
  activeSessionRef: 'tagline.ws.v1.activeSessionRef',
  activeDraftId: 'tagline.ws.v1.activeDraftId',
} as const

const VALID_TABS: ReadonlySet<StudioTab> = new Set([
  'new',
  'rescue',
  'songwriting',
  'session',
])

const FORBIDDEN_DNA_KEYS: ReadonlySet<string> = new Set([
  'rawLyrics',
  'geniusLyrics',
  'fetchedLyrics',
  'scrapedLyrics',
  'fullLyrics',
  'lyrics',
])

export const WORKSPACE_SAVE_DEBOUNCE_MS = 250

interface PendingWrite {
  timerId: number | null
  run: () => void
}

const pendingWrites = new Map<string, PendingWrite>()
let flushListenersBound = false

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

function readJson<T>(key: string): T | null {
  const storage = getStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignore quota / private browsing errors so the UI remains responsive.
  }
}

function removeKey(key: string): void {
  cancelPendingWrite(key)
  const storage = getStorage()
  if (!storage) return
  try {
    storage.removeItem(key)
  } catch {
    // Ignore storage removal errors.
  }
}

function cancelPendingWrite(key: string): void {
  const entry = pendingWrites.get(key)
  if (!entry) return
  if (entry.timerId !== null && typeof window !== 'undefined') {
    window.clearTimeout(entry.timerId)
  }
  pendingWrites.delete(key)
}

function ensureFlushListeners(): void {
  if (flushListenersBound || typeof window === 'undefined') return
  flushListenersBound = true
  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      flushPendingWorkspaceWrites()
    }
  }
  const onPageHide = () => {
    flushPendingWorkspaceWrites()
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', onPageHide)
}

function scheduleWrite(key: string, run: () => void, immediate = false): void {
  cancelPendingWrite(key)
  if (immediate || typeof window === 'undefined') {
    run()
    return
  }
  ensureFlushListeners()
  const timerId = window.setTimeout(() => {
    pendingWrites.delete(key)
    run()
  }, WORKSPACE_SAVE_DEBOUNCE_MS)
  pendingWrites.set(key, { timerId, run })
}

export function flushPendingWorkspaceWrites(): void {
  const entries = Array.from(pendingWrites.entries())
  pendingWrites.clear()
  for (const [, entry] of entries) {
    if (entry.timerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(entry.timerId)
    }
    entry.run()
  }
}

/**
 * Strips any raw Genius/fetched lyrics keys before persisting Inspiration DNA.
 */
export function sanitizeInspirationForStorage(
  inspiration: InspirationDna | null | undefined,
): InspirationDna | null {
  if (!inspiration || typeof inspiration !== 'object') return null
  const clean: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(inspiration)) {
    if (FORBIDDEN_DNA_KEYS.has(key)) continue
    clean[key] = value
  }
  return clean as InspirationDna
}

function sanitizeIdeaForStorage(idea: SongIdea): SongIdea {
  const sanitized: SongIdea = {
    ...idea,
    inspiration: sanitizeInspirationForStorage(idea.inspiration),
  }
  // Avoid duplicating the full GenreTemplate object; genreId restores it on load.
  if (sanitized.genreId) {
    delete sanitized.genre
  }
  return sanitized
}

function hydrateIdeaFromStorage(raw: SongIdea | null, mode: 'generate' | 'rescue'): SongIdea | null {
  if (!raw || typeof raw !== 'object') return null
  const restoredGenre =
    raw.genreId && typeof raw.genreId === 'string'
      ? (genreById(raw.genreId) ?? null)
      : (raw.genre ?? null)
  return {
    ...raw,
    mode,
    realDetails: typeof raw.realDetails === 'string' ? raw.realDetails : '',
    voiceRegister: isVoiceRegister(raw.voiceRegister) ? raw.voiceRegister : 'auto',
    genre: restoredGenre,
    inspiration: sanitizeInspirationForStorage(raw.inspiration),
  }
}

export function loadActiveTab(): StudioTab | null {
  const raw = readJson<unknown>(WORKSPACE_STATE_KEYS.activeTab)
  if (typeof raw === 'string' && VALID_TABS.has(raw as StudioTab)) {
    return raw as StudioTab
  }
  return null
}

export function saveActiveTab(tab: StudioTab): void {
  cancelPendingWrite(WORKSPACE_STATE_KEYS.activeTab)
  writeJson(WORKSPACE_STATE_KEYS.activeTab, tab)
}

export function loadNewIdea(): SongIdea | null {
  const raw = readJson<SongIdea>(WORKSPACE_STATE_KEYS.newIdea)
  return hydrateIdeaFromStorage(raw, 'generate')
}

export function saveNewIdea(idea: SongIdea, options?: { immediate?: boolean }): void {
  const payload = sanitizeIdeaForStorage(idea)
  scheduleWrite(
    WORKSPACE_STATE_KEYS.newIdea,
    () => writeJson(WORKSPACE_STATE_KEYS.newIdea, payload),
    options?.immediate,
  )
}

export function clearNewIdea(): void {
  removeKey(WORKSPACE_STATE_KEYS.newIdea)
}

export function loadRescueIdea(): SongIdea | null {
  const raw = readJson<SongIdea>(WORKSPACE_STATE_KEYS.rescueIdea)
  return hydrateIdeaFromStorage(raw, 'rescue')
}

export function saveRescueIdea(idea: SongIdea, options?: { immediate?: boolean }): void {
  const payload = sanitizeIdeaForStorage(idea)
  scheduleWrite(
    WORKSPACE_STATE_KEYS.rescueIdea,
    () => writeJson(WORKSPACE_STATE_KEYS.rescueIdea, payload),
    options?.immediate,
  )
}

export function clearRescueIdea(): void {
  removeKey(WORKSPACE_STATE_KEYS.rescueIdea)
}

export function loadActiveSessionRef(): ActiveSessionRef | null {
  const raw = readJson<ActiveSessionRef>(WORKSPACE_STATE_KEYS.activeSessionRef)
  if (!raw || typeof raw !== 'object') return null
  if (raw.kind === 'saved' && typeof raw.sessionId === 'string' && raw.sessionId.trim().length > 0) {
    return { kind: 'saved', sessionId: raw.sessionId }
  }
  if (raw.kind === 'blank' && raw.session && typeof raw.session === 'object') {
    const s = raw.session as GenerationSession
    if (typeof s.id === 'string' && s.result && typeof s.result === 'object') {
      return { kind: 'blank', session: s }
    }
  }
  return null
}

export function saveActiveSessionId(sessionId: string): void {
  cancelPendingWrite(WORKSPACE_STATE_KEYS.activeSessionRef)
  writeJson(WORKSPACE_STATE_KEYS.activeSessionRef, {
    kind: 'saved',
    sessionId,
  } satisfies ActiveSessionRef)
}

export function saveBlankSession(
  session: GenerationSession,
  options?: { immediate?: boolean },
): void {
  scheduleWrite(
    WORKSPACE_STATE_KEYS.activeSessionRef,
    () =>
      writeJson(WORKSPACE_STATE_KEYS.activeSessionRef, {
        kind: 'blank',
        session,
      } satisfies ActiveSessionRef),
    options?.immediate,
  )
}

export function clearActiveSessionRef(): void {
  removeKey(WORKSPACE_STATE_KEYS.activeSessionRef)
}

export function loadActiveDraftId(): string | null {
  const raw = readJson<unknown>(WORKSPACE_STATE_KEYS.activeDraftId)
  return typeof raw === 'string' && raw.trim().length > 0 ? raw : null
}

export function saveActiveDraftId(draftId: string): void {
  cancelPendingWrite(WORKSPACE_STATE_KEYS.activeDraftId)
  writeJson(WORKSPACE_STATE_KEYS.activeDraftId, draftId)
}

export function clearActiveDraftId(): void {
  removeKey(WORKSPACE_STATE_KEYS.activeDraftId)
}

export function clearAllWorkspaceState(): void {
  for (const key of Object.values(WORKSPACE_STATE_KEYS)) {
    removeKey(key)
  }
}

export function __resetWorkspaceStateForTests(): void {
  for (const entry of pendingWrites.values()) {
    if (entry.timerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(entry.timerId)
    }
  }
  pendingWrites.clear()
}
