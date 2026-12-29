import Dexie, { type Table } from 'dexie'
import { dedupeVersions, didVersionsChange } from '@/services/versionHistory'
import { sanitizeInspirationForStorage } from '@/services/workspaceState'
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type GenerationSession,
  type SongwritingDraft,
  type VibeProfile,
  type VoiceMemoRecord,
} from '@/types/tagline'

export const TAGLINE_DB_NAME = 'tagline_pwa'
export const MAX_SESSIONS = 200

export const NANOGPT_SUBSCRIPTION_BASE_URL = 'https://nano-gpt.com/api/subscription/v1'
export const NANOGPT_PAYG_BASE_URL = 'https://nano-gpt.com/api/v1'

export const KV_KEYS = {
  settings: 'app_settings',
  apiKey: 'nanogpt_api_key',
} as const

export interface KvEntry {
  key: string
  value: unknown
}

export class TaglineDatabase extends Dexie {
  sessions!: Table<GenerationSession, string>
  vibeVault!: Table<VibeProfile, string>
  drafts!: Table<SongwritingDraft, string>
  voiceMemos!: Table<VoiceMemoRecord, string>
  kv!: Table<KvEntry, string>

  constructor(name = TAGLINE_DB_NAME) {
    super(name)
    this.version(1).stores({
      sessions: 'id, updatedAt, createdAt, pinned',
      vibeVault: 'id, name, updatedAt',
      drafts: 'id, updatedAt, title',
      voiceMemos: 'id, draftId, createdAt',
      kv: 'key',
    })
  }
}

export const db = new TaglineDatabase()

function sessionSortTime(session: GenerationSession): number {
  const raw = session.updatedAt || session.createdAt
  const parsed = Date.parse(raw)
  return Number.isNaN(parsed) ? 0 : parsed
}

/**
 * Enforces the 200-session cap by deleting oldest unpinned sessions first.
 */
export async function enforceSessionCap(
  database: TaglineDatabase = db,
  cap = MAX_SESSIONS,
): Promise<number> {
  const total = await database.sessions.count()
  if (total <= cap) return 0

  const all = await database.sessions.toArray()
  // Oldest first among unpinned; pinned are only dropped if pinned alone exceed cap.
  const sortedForRemoval = [...all].sort((a, b) => {
    const aPinned = a.pinned === true ? 1 : 0
    const bPinned = b.pinned === true ? 1 : 0
    if (aPinned !== bPinned) return aPinned - bPinned
    return sessionSortTime(a) - sessionSortTime(b)
  })

  const overflow = all.length - cap
  const idsToDelete = sortedForRemoval.slice(0, overflow).map((s) => s.id)
  await database.sessions.bulkDelete(idsToDelete)
  return idsToDelete.length
}

function sanitizeSessionIdea(session: GenerationSession): GenerationSession {
  if (!session.idea?.inspiration) return session
  return {
    ...session,
    idea: {
      ...session.idea,
      inspiration: sanitizeInspirationForStorage(session.idea.inspiration),
    },
  }
}

function sanitizeSessionVersions(session: GenerationSession): {
  session: GenerationSession
  changed: boolean
} {
  if (!session.versions || session.versions.length === 0) {
    return { session, changed: false }
  }
  const cleaned = dedupeVersions(session.versions)
  if (!didVersionsChange(session.versions, cleaned)) {
    return { session, changed: false }
  }
  return {
    session: { ...session, versions: cleaned },
    changed: true,
  }
}

export async function upsertSession(
  session: GenerationSession,
  database: TaglineDatabase = db,
): Promise<void> {
  const { session: cleaned } = sanitizeSessionVersions(session)
  const sanitized = sanitizeSessionIdea(cleaned)
  await database.sessions.put(sanitized)
  await enforceSessionCap(database)
}

export async function upsertSessions(
  sessions: readonly GenerationSession[],
  database: TaglineDatabase = db,
): Promise<number> {
  if (sessions.length === 0) return 0
  const cleaned = sessions.map((s) => sanitizeSessionIdea(sanitizeSessionVersions(s).session))
  await database.sessions.bulkPut(cleaned)
  await enforceSessionCap(database)
  return cleaned.length
}

export async function listSessions(
  database: TaglineDatabase = db,
): Promise<GenerationSession[]> {
  const all = await database.sessions.toArray()
  const dirty: GenerationSession[] = []
  const cleanedAll = all.map((s) => {
    const { session, changed } = sanitizeSessionVersions(s)
    if (changed) dirty.push(session)
    return session
  })
  if (dirty.length > 0) {
    // Schedule persistence outside any Dexie liveQuery read-only context.
    setTimeout(() => {
      void database.sessions.bulkPut(dirty).catch(() => {})
    }, 0)
  }
  return cleanedAll.sort((a, b) => {
    const aPinned = a.pinned === true ? 1 : 0
    const bPinned = b.pinned === true ? 1 : 0
    if (aPinned !== bPinned) return bPinned - aPinned
    return sessionSortTime(b) - sessionSortTime(a)
  })
}

export async function getSettings(database: TaglineDatabase = db): Promise<AppSettings> {
  const entry = await database.kv.get(KV_KEYS.settings)
  if (!entry || typeof entry.value !== 'object' || entry.value === null) {
    return { ...DEFAULT_APP_SETTINGS }
  }
  const raw = entry.value as Record<string, unknown>
  return {
    ...DEFAULT_APP_SETTINGS,
    ...raw,
    nanogpt_model:
      typeof raw.nanogpt_model === 'string' && raw.nanogpt_model.trim().length > 0
        ? raw.nanogpt_model.trim()
        : DEFAULT_APP_SETTINGS.nanogpt_model,
    nanogpt_use_subscription:
      typeof raw.nanogpt_use_subscription === 'boolean'
        ? raw.nanogpt_use_subscription
        : DEFAULT_APP_SETTINGS.nanogpt_use_subscription,
    nanogpt_split_model_enabled:
      typeof raw.nanogpt_split_model_enabled === 'boolean'
        ? raw.nanogpt_split_model_enabled
        : DEFAULT_APP_SETTINGS.nanogpt_split_model_enabled,
    nanogpt_fast_model:
      typeof raw.nanogpt_fast_model === 'string' ? raw.nanogpt_fast_model.trim() : '',
    favorite_models: Array.isArray(raw.favorite_models)
      ? raw.favorite_models.filter((x): x is string => typeof x === 'string')
      : [],
    favorite_genres: Array.isArray(raw.favorite_genres)
      ? raw.favorite_genres.filter((x): x is string => typeof x === 'string')
      : [],
    favorite_moods: Array.isArray(raw.favorite_moods)
      ? raw.favorite_moods.filter((x): x is string => typeof x === 'string')
      : [],
  }
}

export async function saveSettings(
  patch: Partial<AppSettings>,
  database: TaglineDatabase = db,
): Promise<AppSettings> {
  const current = await getSettings(database)
  const next: AppSettings = { ...current, ...patch }
  await database.kv.put({ key: KV_KEYS.settings, value: next })
  return next
}

export async function getApiKey(database: TaglineDatabase = db): Promise<string | null> {
  const entry = await database.kv.get(KV_KEYS.apiKey)
  if (!entry || typeof entry.value !== 'string') return null
  const trimmed = entry.value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export async function setApiKey(
  apiKey: string,
  database: TaglineDatabase = db,
): Promise<void> {
  const trimmed = apiKey.trim()
  if (trimmed.length === 0) {
    await database.kv.delete(KV_KEYS.apiKey)
    return
  }
  await database.kv.put({ key: KV_KEYS.apiKey, value: trimmed })
}

export async function clearApiKey(database: TaglineDatabase = db): Promise<void> {
  await database.kv.delete(KV_KEYS.apiKey)
}

export function resolveBaseUrl(useSubscription: boolean): string {
  return useSubscription ? NANOGPT_SUBSCRIPTION_BASE_URL : NANOGPT_PAYG_BASE_URL
}

export function resolveFastModel(settings: Pick<AppSettings, 'nanogpt_model' | 'nanogpt_split_model_enabled' | 'nanogpt_fast_model'>): string {
  if (settings.nanogpt_split_model_enabled && settings.nanogpt_fast_model.trim().length > 0) {
    return settings.nanogpt_fast_model.trim()
  }
  return settings.nanogpt_model.trim() || DEFAULT_APP_SETTINGS.nanogpt_model
}

export async function getBaseUrl(database: TaglineDatabase = db): Promise<string> {
  const s = await getSettings(database)
  return resolveBaseUrl(s.nanogpt_use_subscription)
}

export async function getActiveModel(database: TaglineDatabase = db): Promise<string> {
  const s = await getSettings(database)
  return s.nanogpt_model
}
