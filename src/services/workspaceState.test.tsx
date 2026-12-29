// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { db, upsertSession } from '@/db/taglineDb'
import { saveDraft } from '@/services/draftService'
import {
  WORKSPACE_SAVE_DEBOUNCE_MS,
  __resetWorkspaceStateForTests,
  flushPendingWorkspaceWrites,
  loadNewIdea,
  sanitizeInspirationForStorage,
  saveActiveDraftId,
  saveActiveSessionId,
  saveActiveTab,
  saveBlankSession,
  saveNewIdea,
} from '@/services/workspaceState'
import type { GenerationSession, InspirationDna } from '@/types/tagline'

describe('workspaceState persistence & App restoration', () => {
  beforeEach(async () => {
    localStorage.clear()
    __resetWorkspaceStateForTests()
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
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('strips forbidden raw Genius lyrics keys from persisted Inspiration DNA', () => {
    const rawDna = {
      artist: 'Reference Artist',
      songTitle: 'Reference Song',
      vocalTags: ['dry close-mic vocal'],
      soundGrooveTags: ['warm analog drums'],
      geniusLyrics: 'should never be stored',
      rawLyrics: 'secret lyrics',
    } as unknown as InspirationDna

    const sanitized = sanitizeInspirationForStorage(rawDna)
    expect(sanitized?.vocalTags).toEqual(['dry close-mic vocal'])
    expect(sanitized?.soundGrooveTags).toEqual(['warm analog drums'])
    expect(sanitized && 'geniusLyrics' in sanitized).toBe(false)
    expect(sanitized && 'rawLyrics' in sanitized).toBe(false)

    saveNewIdea({ rawIdea: 'Midnight drive', inspiration: rawDna }, { immediate: true })
    const loaded = loadNewIdea()
    expect(loaded?.inspiration?.vocalTags).toEqual(['dry close-mic vocal'])
    expect(loaded?.inspiration && 'geniusLyrics' in loaded.inspiration).toBe(false)
  })

  it('debounces writes and flushes immediately on visibilitychange hidden / pagehide', () => {
    vi.useFakeTimers()
    saveNewIdea({ rawIdea: 'Draft before close', mode: 'generate' })
    expect(loadNewIdea()).toBeNull()

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(loadNewIdea()?.rawIdea).toBe('Draft before close')

    saveNewIdea({ rawIdea: 'Second draft', mode: 'generate' })
    act(() => {
      vi.advanceTimersByTime(WORKSPACE_SAVE_DEBOUNCE_MS + 20)
    })
    expect(loadNewIdea()?.rawIdea).toBe('Second draft')

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    })
  })

  it('persists active tab across remount', async () => {
    const user = userEvent.setup()
    const first = render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Rescue' }))
    expect(screen.getByLabelText('Original lyrics')).toBeInTheDocument()
    first.unmount()

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByLabelText('Original lyrics')).toBeInTheDocument()
  })

  it('restores in-progress newIdea & rescueIdea after remount and Clear wipes saved draft', async () => {
    const user = userEvent.setup()
    const first = render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    const ideaInput = screen.getByLabelText('Song idea')
    await user.type(ideaInput, 'Late night diner coffee')
    await user.click(screen.getByRole('button', { name: 'Rescue' }))
    await user.type(screen.getByLabelText('Rescue notes / what to fix'), 'Tighten Verse 2')
    flushPendingWorkspaceWrites()
    first.unmount()

    const second = render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByLabelText('Rescue notes / what to fix')).toHaveValue('Tighten Verse 2')

    await user.click(screen.getByRole('button', { name: 'New' }))
    expect(screen.getByLabelText('Song idea')).toHaveValue('Late night diner coffee')

    // Clear wipes saved New Song draft
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getByLabelText('Song idea')).toHaveValue('')
    flushPendingWorkspaceWrites()
    second.unmount()

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByLabelText('Song idea')).toHaveValue('')
  })

  it('reopens saved activeSessionId from Dexie and falls back cleanly if deleted', async () => {
    const now = new Date().toISOString()
    const saved: GenerationSession = {
      id: 'sess_restore_1',
      createdAt: now,
      updatedAt: now,
      idea: { rawIdea: 'Stormy dock', mode: 'generate' },
      result: {
        title: 'Harbor Lights',
        lyrics: '[Verse 1]\nSalt on the railing tonight',
        stylePrompt: 'indie folk, dry vocal',
        excludeStyles: 'metal',
      },
      evalSummary: null,
      versions: [],
      pinned: false,
      tags: [],
    }
    await upsertSession(saved)
    saveActiveTab('session')
    saveActiveSessionId(saved.id)

    const first = render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Harbor Lights')
    })
    first.unmount()

    // Delete from Dexie -> graceful fallback to empty session view
    await db.sessions.delete(saved.id)
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'No Active Session' })).toBeInTheDocument()
    })
  })

  it('restores unsaved blank session paste without requiring Dexie persistence', () => {
    const now = new Date().toISOString()
    const blankPaste: GenerationSession = {
      id: 'sess_blank_paste',
      createdAt: now,
      updatedAt: now,
      idea: { rawIdea: '', mode: 'generate', isDirectPaste: true },
      result: {
        title: 'Scratch Paste',
        lyrics: '[Chorus]\nHolding onto morning light',
        stylePrompt: 'acoustic pop',
        excludeStyles: '',
      },
      evalSummary: null,
      versions: [],
      pinned: false,
      tags: [],
    }
    saveActiveTab('session')
    saveBlankSession(blankPaste, { immediate: true })

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByLabelText('Song title')).toHaveValue('Scratch Paste')
    expect(screen.getByLabelText('Lyrics')).toHaveValue('[Chorus]\nHolding onto morning light')
  })

  it('reopens the exact active Write draft ID on mount', async () => {
    const now = new Date().toISOString()
    const newer = await saveDraft({
      id: 'draft_newer',
      title: 'Newer Draft',
      lyrics: 'Newer lyrics',
      targetGenreMood: '',
      boneyard: '',
      bpm: 100,
      timeSignature: '4/4',
      createdAt: now,
      updatedAt: new Date(Date.now() + 5000).toISOString(),
    })
    const target = await saveDraft({
      id: 'draft_target',
      title: 'Exact Active Draft',
      lyrics: 'Keep editing me',
      targetGenreMood: '',
      boneyard: '',
      bpm: 92,
      timeSignature: '4/4',
      createdAt: now,
      updatedAt: now,
    })
    expect(newer.id).toBe('draft_newer')

    saveActiveTab('songwriting')
    saveActiveDraftId(target.id)

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByLabelText('Working title')).toHaveValue('Exact Active Draft')
    })
    expect(screen.getByDisplayValue('Keep editing me')).toBeInTheDocument()
  })
})
