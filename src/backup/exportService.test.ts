import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  EXPORT_FORMATS,
  ExportError,
  buildSunoPack,
  buildUniversalBackupFromDb,
  encodeHistoryFile,
  encodeSessionFile,
  encodeUniversalBackup,
  importUniversalBackupIntoDb,
  parseImport,
  parseUniversalBackup,
} from '@/backup/exportService'
import {
  MAX_SESSIONS,
  TaglineDatabase,
  getApiKey,
  getSettings,
  listSessions,
  saveSettings,
  setApiKey,
  upsertSession,
} from '@/db/taglineDb'
import type { GenerationSession, VibeProfile } from '@/types/tagline'

function makeSession(overrides: Partial<GenerationSession> = {}): GenerationSession {
  const now = new Date('2026-12-27T12:00:00.000Z').toISOString()
  return {
    id: overrides.id ?? 'sess-1',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    pinned: overrides.pinned ?? false,
    idea: overrides.idea ?? { rawIdea: 'Late night drive home', moods: ['Bittersweet'] },
    result: overrides.result ?? {
      title: 'Cold Drive Home',
      lyrics: '[Verse 1]\nYou left your jacket on my chair',
      stylePrompt: 'indie folk, intimate midtempo, 88 BPM',
      excludeStyles: 'metal, trap',
    },
  }
}

describe('Dexie tagline_pwa & ExportService', () => {
  let testDb: TaglineDatabase

  beforeEach(() => {
    testDb = new TaglineDatabase(`tagline_test_${crypto.randomUUID()}`)
  })

  afterEach(async () => {
    await testDb.delete()
  })

  it('caps sessions at 200 and drops oldest unpinned first', async () => {
    const pinnedOld = makeSession({
      id: 'pinned-old',
      updatedAt: '2026-01-01T00:00:00.000Z',
      pinned: true,
    })
    await upsertSession(pinnedOld, testDb)

    for (let i = 0; i < MAX_SESSIONS + 5; i++) {
      const ts = new Date(Date.UTC(2026, 1, 1, 0, i, 0)).toISOString()
      await upsertSession(makeSession({ id: `s-${i}`, updatedAt: ts }), testDb)
    }

    const all = await listSessions(testDb)
    expect(all).toHaveLength(MAX_SESSIONS)
    expect(all.some((s) => s.id === 'pinned-old')).toBe(true)
    expect(all.some((s) => s.id === 's-0')).toBe(false)
    expect(all.some((s) => s.id === `s-${MAX_SESSIONS + 4}`)).toBe(true)
  })

  it('stores voice memos as Blobs locally', async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' })
    await testDb.voiceMemos.put({
      id: 'memo-1',
      draftId: 'draft-1',
      title: 'Chorus hum',
      mimeType: 'audio/webm',
      blob,
      createdAt: new Date().toISOString(),
    })

    const saved = await testDb.voiceMemos.get('memo-1')
    expect(saved?.title).toBe('Chorus hum')
    expect(saved?.blob).toBeDefined()
    expect(saved?.blob.size).toBe(4)
  })

  it('round-trips tagline.session and tagline.history envelopes', () => {
    const session = makeSession({ id: 'round-trip-1' })
    const encodedSession = encodeSessionFile(session)
    const parsedSession = JSON.parse(encodedSession)
    expect(parsedSession.format).toBe(EXPORT_FORMATS.session)
    expect(parseImport(encodedSession)).toEqual([session])

    const history = [session, makeSession({ id: 'round-trip-2' })]
    const encodedHistory = encodeHistoryFile(history)
    const parsedHistory = JSON.parse(encodedHistory)
    expect(parsedHistory.format).toBe(EXPORT_FORMATS.history)
    expect(parseImport(encodedHistory).map((s) => s.id)).toEqual(['round-trip-1', 'round-trip-2'])
  })

  it('round-trips universal tagline.backup including settings, vibes, and API key', async () => {
    const vibe: VibeProfile = { id: 'vibe-1', name: 'Warm Tape', styleSeed: 'analog soul, 84 BPM' }
    await saveSettings(
      {
        nanogpt_model: 'anthropic/claude-sonnet-4',
        nanogpt_use_subscription: false,
        nanogpt_split_model_enabled: true,
        nanogpt_fast_model: 'openai/gpt-4o-mini',
        favorite_models: ['anthropic/claude-sonnet-4'],
      },
      testDb,
    )
    await setApiKey('sk-test-12345', testDb)
    await upsertSession(makeSession({ id: 'bk-1' }), testDb)
    await testDb.vibeVault.put(vibe)

    const rawBackup = await buildUniversalBackupFromDb(testDb)
    const envelope = JSON.parse(rawBackup)
    expect(envelope.format).toBe(EXPORT_FORMATS.backup)
    expect(envelope.apiKey).toBe('sk-test-12345')

    const parsed = parseUniversalBackup(rawBackup)
    expect(parsed.apiKey).toBe('sk-test-12345')
    expect(parsed.sessions).toHaveLength(1)
    expect(parsed.vibes).toHaveLength(1)

    const restoreDb = new TaglineDatabase(`tagline_restore_${crypto.randomUUID()}`)
    try {
      // Seed an existing session to confirm merge/upsert-by-id preserves non-overlapping items.
      await upsertSession(makeSession({ id: 'existing-keep' }), restoreDb)
      const outcome = await importUniversalBackupIntoDb(parsed, restoreDb)
      expect(outcome).toEqual({
        sessionsImported: 1,
        vibesImported: 1,
        settingsRestored: true,
        apiKeyRestored: true,
      })

      const sessions = await listSessions(restoreDb)
      expect(sessions.map((s) => s.id).sort()).toEqual(['bk-1', 'existing-keep'])
      expect(await getApiKey(restoreDb)).toBe('sk-test-12345')
      const restoredSettings = await getSettings(restoreDb)
      expect(restoredSettings.nanogpt_model).toBe('anthropic/claude-sonnet-4')
      expect(restoredSettings.nanogpt_use_subscription).toBe(false)
      expect(restoredSettings.nanogpt_split_model_enabled).toBe(true)
      expect(restoredSettings.nanogpt_fast_model).toBe('openai/gpt-4o-mini')
    } finally {
      await restoreDb.delete()
    }
  })

  it('validates malformed backup and export files strictly', () => {
    expect(() => parseImport('not-json')).toThrow(ExportError)
    expect(() => parseImport('{"format":"tagline.session","session":{"id":"x"}}')).toThrow(
      ExportError,
    )
    expect(() => parseUniversalBackup('{"format":"tagline.backup","settings":"bad"}')).toThrow(
      ExportError,
    )
    const sessionFallback = encodeUniversalBackup({
      settings: {},
      sessions: [makeSession({ id: 's-ok' })],
    })
    expect(parseUniversalBackup(sessionFallback).sessions[0].id).toBe('s-ok')
  })

  it('builds a clean Suno pack string', () => {
    const s = makeSession()
    const pack = buildSunoPack(s.idea, s.result)
    expect(pack).toContain('TITLE: Cold Drive Home')
    expect(pack).toContain('=== STYLE (Suno Style field) ===')
    expect(pack).toContain('=== EXCLUDE STYLES ===')
    expect(pack).toContain('=== LYRICS (Suno Lyrics field) ===')
  })
})
