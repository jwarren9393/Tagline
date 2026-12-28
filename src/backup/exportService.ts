import {
  db,
  getApiKey,
  getSettings,
  listSessions,
  saveSettings,
  setApiKey,
  upsertSessions,
  type TaglineDatabase,
} from '@/db/taglineDb'
import { dedupeVersions } from '@/services/versionHistory'
import type {
  AppSettings,
  GenerationResult,
  GenerationSession,
  SongIdea,
  SongVersion,
  VibeProfile,
} from '@/types/tagline'

export const EXPORT_FORMATS = {
  session: 'tagline.session',
  sessionVersion: 1,
  history: 'tagline.history',
  historyVersion: 1,
  backup: 'tagline.backup',
  backupVersion: 1,
} as const

export class ExportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExportError'
  }
}

export interface SessionEnvelope {
  format: typeof EXPORT_FORMATS.session
  version: number
  exportedAt: string
  session: GenerationSession
}

export interface HistoryEnvelope {
  format: typeof EXPORT_FORMATS.history
  version: number
  exportedAt: string
  sessions: GenerationSession[]
}

export interface UniversalBackupEnvelope {
  format: typeof EXPORT_FORMATS.backup
  version: number
  exportedAt: string
  settings: Partial<AppSettings> & Record<string, unknown>
  apiKey?: string
  sessions: GenerationSession[]
  vibes?: VibeProfile[]
}

export interface UniversalBackupData {
  settings: Record<string, unknown>
  sessions: GenerationSession[]
  vibes: VibeProfile[]
  apiKey: string | null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertValidSession(value: unknown, indexLabel = 'session'): GenerationSession {
  if (!isPlainObject(value)) {
    throw new ExportError(`Invalid ${indexLabel}: expected an object.`)
  }
  const id = typeof value.id === 'string' ? value.id.trim() : ''
  if (id.length === 0) {
    throw new ExportError(`Invalid ${indexLabel}: missing string "id".`)
  }
  if (!isPlainObject(value.idea)) {
    throw new ExportError(`Invalid ${indexLabel} "${id}": missing "idea" object.`)
  }
  if (!isPlainObject(value.result)) {
    throw new ExportError(`Invalid ${indexLabel} "${id}": missing "result" object.`)
  }
  const now = new Date().toISOString()
  const versions = Array.isArray(value.versions)
    ? dedupeVersions(value.versions as SongVersion[])
    : undefined
  return {
    ...value,
    id,
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : now,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : now,
    idea: value.idea as SongIdea,
    result: value.result as GenerationResult,
    pinned: value.pinned === true,
    ...(versions ? { versions } : {}),
  }
}

function assertValidVibe(value: unknown, index: number): VibeProfile {
  if (!isPlainObject(value)) {
    throw new ExportError(`Invalid vibe at index ${index}: expected an object.`)
  }
  const id = typeof value.id === 'string' ? value.id.trim() : ''
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  if (id.length === 0 || name.length === 0) {
    throw new ExportError(`Invalid vibe at index ${index}: missing "id" or "name".`)
  }
  return {
    ...value,
    id,
    name,
  }
}

export function buildSunoPack(idea: SongIdea, result: GenerationResult): string {
  const lines: string[] = []
  if (result.title.trim().length > 0) {
    lines.push(`TITLE: ${result.title.trim()}`, '')
  }
  lines.push('=== STYLE (Suno Style field) ===', result.stylePrompt.trim(), '')
  lines.push(
    '=== EXCLUDE STYLES ===',
    result.excludeStyles.trim().length === 0 ? '(none)' : result.excludeStyles.trim(),
    '',
  )
  lines.push('=== LYRICS (Suno Lyrics field) ===', result.lyrics.trim(), '')
  lines.push('=== ORIGINAL TAGLINE PROMPT ===', idea.rawIdea.trim())
  if (idea.titleHint?.trim()) lines.push('', `Title hint: ${idea.titleHint.trim()}`)
  if (idea.referenceVibes?.trim()) lines.push(`Vibes: ${idea.referenceVibes.trim()}`)
  if (idea.constraints?.trim()) lines.push(`Constraints: ${idea.constraints.trim()}`)
  if (idea.genre?.label) lines.push(`Genre: ${idea.genre.label}`)
  if (idea.moods && idea.moods.length > 0) lines.push(`Moods: ${idea.moods.join(', ')}`)
  return lines.join('\n').trim()
}

export function createSessionEnvelope(session: GenerationSession): SessionEnvelope {
  return {
    format: EXPORT_FORMATS.session,
    version: EXPORT_FORMATS.sessionVersion,
    exportedAt: new Date().toISOString(),
    session,
  }
}

export function createHistoryEnvelope(sessions: readonly GenerationSession[]): HistoryEnvelope {
  return {
    format: EXPORT_FORMATS.history,
    version: EXPORT_FORMATS.historyVersion,
    exportedAt: new Date().toISOString(),
    sessions: [...sessions],
  }
}

export function createUniversalBackupEnvelope(params: {
  settings: Record<string, unknown>
  sessions: readonly GenerationSession[]
  vibes?: readonly VibeProfile[]
  apiKey?: string | null
}): UniversalBackupEnvelope {
  const trimmedKey = params.apiKey?.trim()
  const envelope: UniversalBackupEnvelope = {
    format: EXPORT_FORMATS.backup,
    version: EXPORT_FORMATS.backupVersion,
    exportedAt: new Date().toISOString(),
    settings: { ...params.settings },
    sessions: [...params.sessions],
  }
  if (trimmedKey && trimmedKey.length > 0) {
    envelope.apiKey = trimmedKey
  }
  if (params.vibes && params.vibes.length > 0) {
    envelope.vibes = [...params.vibes]
  }
  return envelope
}

export function encodeSessionFile(session: GenerationSession): string {
  return JSON.stringify(createSessionEnvelope(session), null, 2)
}

export function encodeHistoryFile(sessions: readonly GenerationSession[]): string {
  return JSON.stringify(createHistoryEnvelope(sessions), null, 2)
}

export function encodeUniversalBackup(params: {
  settings: Record<string, unknown>
  sessions: readonly GenerationSession[]
  vibes?: readonly VibeProfile[]
  apiKey?: string | null
}): string {
  return JSON.stringify(createUniversalBackupEnvelope(params), null, 2)
}

function parseJsonObject(raw: string, errorMsg: string): Record<string, unknown> {
  let decoded: unknown
  try {
    decoded = JSON.parse(raw)
  } catch {
    throw new ExportError(errorMsg)
  }
  if (!isPlainObject(decoded)) {
    throw new ExportError(errorMsg)
  }
  return decoded
}

/**
 * Parse a Tagline session or history export file into validated sessions.
 */
export function parseImport(raw: string): GenerationSession[] {
  const map = parseJsonObject(raw, 'Not a Tagline export file.')
  const format = typeof map.format === 'string' ? map.format.trim() : ''

  if (format === EXPORT_FORMATS.session || 'session' in map) {
    if (!isPlainObject(map.session)) {
      throw new ExportError('Session export is missing session data.')
    }
    return [assertValidSession(map.session, 'session')]
  }

  if (format === EXPORT_FORMATS.history || 'sessions' in map) {
    if (!Array.isArray(map.sessions)) {
      throw new ExportError('History export is missing sessions.')
    }
    return map.sessions.map((item, idx) => assertValidSession(item, `sessions[${idx}]`))
  }

  if ('id' in map && 'idea' in map && 'result' in map) {
    return [assertValidSession(map, 'session')]
  }

  throw new ExportError('Unrecognized file. Export a session or history from Tagline first.')
}

/**
 * Parse a universal backup file (or fall back to session/history files).
 */
export function parseUniversalBackup(raw: string): UniversalBackupData {
  const map = parseJsonObject(raw, 'Not a Tagline backup file.')
  const format = typeof map.format === 'string' ? map.format.trim() : ''

  if (format === EXPORT_FORMATS.backup || 'settings' in map) {
    if (map.settings !== undefined && !isPlainObject(map.settings)) {
      throw new ExportError('Backup settings field must be an object.')
    }
    const settings = isPlainObject(map.settings) ? { ...map.settings } : {}
    const apiKey =
      typeof map.apiKey === 'string' && map.apiKey.trim().length > 0 ? map.apiKey.trim() : null

    if (map.sessions !== undefined && !Array.isArray(map.sessions)) {
      throw new ExportError('Backup sessions field must be an array.')
    }
    const sessions = Array.isArray(map.sessions)
      ? map.sessions.map((item, idx) => assertValidSession(item, `sessions[${idx}]`))
      : []

    if (map.vibes !== undefined && !Array.isArray(map.vibes)) {
      throw new ExportError('Backup vibes field must be an array.')
    }
    const vibes = Array.isArray(map.vibes)
      ? map.vibes.map((item, idx) => assertValidVibe(item, idx))
      : []

    return { settings, sessions, vibes, apiKey }
  }

  // Also accept session or history files in the universal importer.
  return {
    settings: {},
    sessions: parseImport(raw),
    vibes: [],
    apiKey: null,
  }
}

export async function buildUniversalBackupFromDb(
  database: TaglineDatabase = db,
): Promise<string> {
  const [settings, apiKey, sessions, vibes] = await Promise.all([
    getSettings(database),
    getApiKey(database),
    listSessions(database),
    database.vibeVault.toArray(),
  ])
  return encodeUniversalBackup({ settings, apiKey, sessions, vibes })
}

export async function importSessionsIntoDb(
  sessions: readonly GenerationSession[],
  database: TaglineDatabase = db,
): Promise<{ sessionsImported: number }> {
  const count = await upsertSessions(sessions, database)
  return { sessionsImported: count }
}

export async function importUniversalBackupIntoDb(
  backup: UniversalBackupData,
  database: TaglineDatabase = db,
): Promise<{
  sessionsImported: number
  vibesImported: number
  settingsRestored: boolean
  apiKeyRestored: boolean
}> {
  const sessionsImported = await upsertSessions(backup.sessions, database)
  let vibesImported = 0
  if (backup.vibes.length > 0) {
    await database.vibeVault.bulkPut([...backup.vibes])
    vibesImported = backup.vibes.length
  }

  const settingsRestored = Object.keys(backup.settings).length > 0
  if (settingsRestored) {
    await saveSettings(backup.settings as Partial<AppSettings>, database)
  }

  let apiKeyRestored = false
  if (backup.apiKey !== null && backup.apiKey.trim().length > 0) {
    await setApiKey(backup.apiKey, database)
    apiKeyRestored = true
  }

  return { sessionsImported, vibesImported, settingsRestored, apiKeyRestored }
}

export function safeFileBase(title: string, fallback = 'tagline'): string {
  const cleaned = title
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '_')
    .toLowerCase()
  if (cleaned.length === 0) return fallback
  return cleaned.length > 48 ? cleaned.slice(0, 48) : cleaned
}

export function downloadTextFile(
  filename: string,
  contents: string,
  mimeType = 'application/json',
): void {
  const blob = new Blob([contents], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
