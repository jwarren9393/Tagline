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

    // Clear all wipes saved New Song draft (inline confirmation)
    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    await user.click(screen.getByRole('button', { name: 'Confirm clear' }))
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

  it('persists realDetails & voiceRegister across remount, clears on Clear, and saves/restores voiceRegister (never realDetails) in Vibe Vault', async () => {
    const user = userEvent.setup()
    const first = render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    // Defaults: realDetails empty with real placeholder, voiceRegister defaults to Auto
    const realDetailsInput = screen.getByLabelText('Real details / lines to weave in (optional)')
    expect(realDetailsInput).toHaveValue('')
    expect(realDetailsInput).toHaveAttribute(
      'placeholder',
      expect.stringContaining("ten years"),
    )
    expect(
      screen.getByRole('radio', { name: 'Auto (match genre)' }),
    ).toHaveAttribute('aria-checked', 'true')

    await user.type(screen.getByLabelText('Song idea'), 'Leaving the duplex after ten years')
    await user.click(realDetailsInput)
    await user.paste('Ten years of split rent; "I ain\'t waitin\' on another Friday"')
    await user.click(screen.getByRole('radio', { name: 'Southern / soulful / colloquial' }))
    expect(
      screen.getByRole('radio', { name: 'Southern / soulful / colloquial' }),
    ).toHaveAttribute('aria-checked', 'true')

    // Save current vibe to Vibe Vault: voiceRegister is saved, realDetails is NOT
    await user.click(screen.getByRole('button', { name: 'Vibe Vault' }))
    await user.click(screen.getByRole('button', { name: 'Save current' }))
    await user.type(screen.getByLabelText('Vibe name'), 'Front Porch Soul')
    await user.type(screen.getByLabelText('Vibe style seed'), 'southern soul, warm organ, 74 BPM')
    await user.click(screen.getByRole('button', { name: 'Save vibe' }))

    await waitFor(async () => {
      const savedVibes = await db.vibeVault.toArray()
      expect(savedVibes).toHaveLength(1)
      expect(savedVibes[0].voiceRegister).toBe('vernacular')
      expect('realDetails' in savedVibes[0]).toBe(false)
    })
    await user.click(screen.getByRole('button', { name: 'Close Vibe Vault' }))

    // Flush & remount -> realDetails and voiceRegister both restored
    flushPendingWorkspaceWrites()
    first.unmount()

    const second = render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )
    expect(
      screen.getByLabelText('Real details / lines to weave in (optional)'),
    ).toHaveValue('Ten years of split rent; "I ain\'t waitin\' on another Friday"')
    expect(
      screen.getByRole('radio', { name: 'Southern / soulful / colloquial' }),
    ).toHaveAttribute('aria-checked', 'true')

    // Clear all resets both realDetails and voiceRegister back to defaults
    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    await user.click(screen.getByRole('button', { name: 'Confirm clear' }))
    expect(screen.getByLabelText('Real details / lines to weave in (optional)')).toHaveValue('')
    expect(
      screen.getByRole('radio', { name: 'Auto (match genre)' }),
    ).toHaveAttribute('aria-checked', 'true')

    // Applying the saved Vibe Vault preset restores voiceRegister without injecting realDetails
    await user.click(screen.getByRole('button', { name: 'Vibe Vault' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Front Porch Soul/i })).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /^Front Porch Soul/i }))
    expect(
      screen.getByRole('radio', { name: 'Southern / soulful / colloquial' }),
    ).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByLabelText('Real details / lines to weave in (optional)')).toHaveValue('')

    second.unmount()
  })

  it('preserves realDetails and voiceRegister across Edit as new idea from Session', async () => {
    const user = userEvent.setup()
    const now = new Date().toISOString()
    const saved: GenerationSession = {
      id: 'sess_edit_new_idea',
      createdAt: now,
      updatedAt: now,
      idea: {
        rawIdea: 'Splitting rent for ten years',
        realDetails: 'Ten years; "I ain\'t waitin\' on another Friday"',
        voiceRegister: 'storyteller',
        mode: 'generate',
      },
      result: {
        title: 'Duplex Key',
        lyrics: '[Verse 1]\nTen years of split rent',
        stylePrompt: 'country soul, 78 BPM',
        excludeStyles: 'EDM',
      },
      evalSummary: null,
      versions: [],
      pinned: false,
      tags: [],
    }
    await upsertSession(saved)
    saveActiveTab('session')
    saveActiveSessionId(saved.id)

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('Song title')).toHaveValue('Duplex Key')
    })

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit as new idea' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Song idea')).toHaveValue('Splitting rent for ten years')
    })
    expect(screen.getByLabelText('Real details / lines to weave in (optional)')).toHaveValue(
      'Ten years; "I ain\'t waitin\' on another Friday"',
    )
    expect(
      screen.getByRole('radio', { name: 'Plainspoken storyteller' }),
    ).toHaveAttribute('aria-checked', 'true')
  })

  it('Clear all resets every New field & Inspiration DNA and detaches active Session while preserving it in History', async () => {
    const user = userEvent.setup()
    const now = new Date().toISOString()
    const saved: GenerationSession = {
      id: 'sess_keep_safe_1',
      createdAt: now,
      updatedAt: now,
      idea: {
        rawIdea: 'Rain on tin roof',
        mode: 'generate',
      },
      result: {
        title: 'Tin Roof Rain',
        lyrics: '[Verse 1]\nListening to the storm',
        stylePrompt: 'folk, dry acoustic',
        excludeStyles: 'metal',
      },
      evalSummary: null,
      versions: [],
      pinned: false,
      tags: [],
    }
    await upsertSession(saved)
    saveActiveTab('new')
    saveActiveSessionId(saved.id)
    saveNewIdea(
      {
        rawIdea: 'Late night diner',
        realDetails: 'Two booths by the register',
        titleHint: 'Neon Booth',
        referenceVibes: 'warm tape saturation',
        constraints: 'No bridge',
        genreId: 'indie-folk',
        moods: ['Wistful'],
        targetBpm: 88,
        voiceRegister: 'vernacular',
        mode: 'generate',
        inspiration: {
          artist: 'Ref Artist',
          songTitle: 'Ref Song',
          vocalTags: ['close-mic baritone'],
          soundGrooveTags: ['brushed snare'],
          borrow: {
            vocals: true,
            soundGroove: true,
            tempoBpm: true,
            lyricCadence: false,
          },
          audioProfile: { bpm: 88 },
        },
      },
      { immediate: true },
    )

    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByLabelText('Song idea')).toHaveValue('Late night diner')
    })
    expect(screen.getByLabelText('Target BPM (optional)')).toHaveValue(88)
    expect(screen.getByTestId('dna-preview-card')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(
      screen.getByText(/Clear all New fields and active Session\? History stays safe\./i),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirm clear' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Song idea')).toHaveValue('')
    })
    expect(screen.getByLabelText('Real details / lines to weave in (optional)')).toHaveValue('')
    expect(screen.getByLabelText('Title hint (optional)')).toHaveValue('')
    expect(screen.getByLabelText('Reference vibes (optional)')).toHaveValue('')
    expect(screen.getByLabelText('Constraints (optional)')).toHaveValue('')
    expect(screen.getByLabelText('Target BPM (optional)')).toHaveValue(null)
    expect(screen.getByRole('radio', { name: 'Auto (match genre)' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.queryByTestId('dna-preview-card')).not.toBeInTheDocument()

    // Active Session is detached cleanly
    await user.click(screen.getByRole('button', { name: 'Session' }))
    expect(screen.getByRole('heading', { name: 'No Active Session' })).toBeInTheDocument()

    // Prior session remains intact in Dexie History
    const persisted = await db.sessions.get(saved.id)
    expect(persisted?.result.title).toBe('Tin Roof Rain')
  })

  it('scrubs raw Genius lyrics in upsertSession and History Load seed restores full seed into New', async () => {
    const user = userEvent.setup()
    const now = new Date().toISOString()
    const rawDna = {
      artist: 'Reference Artist',
      songTitle: 'Reference Track',
      vocalTags: ['breathy alto'],
      soundGrooveTags: ['dry drums', 'analog bass'],
      borrow: {
        vocals: true,
        soundGroove: false,
        tempoBpm: true,
        lyricCadence: false,
      },
      audioProfile: { bpm: 92 },
      geniusLyrics: 'MUST NEVER BE STORED',
      rawLyrics: 'ALSO SCRUBBED',
    } as unknown as InspirationDna

    await upsertSession({
      id: 'sess_seed_capture',
      createdAt: now,
      updatedAt: now,
      idea: {
        rawIdea: 'Driving home after the show',
        realDetails: '"Meet me by the parking ramp"',
        titleHint: 'Parking Ramp',
        referenceVibes: 'warm tape',
        constraints: 'Short outro',
        genreId: 'indie-folk',
        moods: ['Wistful'],
        targetBpm: 92,
        voiceRegister: 'blunt',
        mode: 'generate',
        inspiration: rawDna,
      },
      result: {
        title: 'Parking Ramp',
        lyrics: '[Verse 1]\nTaillights fading down the hill',
        stylePrompt: 'indie folk, dry vocal, 92 BPM',
        excludeStyles: 'metal',
      },
      evalSummary: null,
      versions: [],
      pinned: false,
      tags: [],
    })

    const stored = await db.sessions.get('sess_seed_capture')
    expect(stored?.idea.inspiration?.vocalTags).toEqual(['breathy alto'])
    expect(stored?.idea.inspiration?.borrow?.soundGroove).toBe(false)
    expect(stored?.idea.inspiration && 'geniusLyrics' in stored.idea.inspiration).toBe(false)
    expect(stored?.idea.inspiration && 'rawLyrics' in stored.idea.inspiration).toBe(false)

    render(
      <MemoryRouter initialEntries={['/history']}>
        <App />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Parking Ramp')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Load seed in New' }))

    await waitFor(() => {
      expect(screen.getByLabelText('Song idea')).toHaveValue('Driving home after the show')
    })
    expect(screen.getByLabelText('Real details / lines to weave in (optional)')).toHaveValue(
      '"Meet me by the parking ramp"',
    )
    expect(screen.getByLabelText('Title hint (optional)')).toHaveValue('Parking Ramp')
    expect(screen.getByLabelText('Reference vibes (optional)')).toHaveValue('warm tape')
    expect(screen.getByLabelText('Constraints (optional)')).toHaveValue('Short outro')
    expect(screen.getByLabelText('Target BPM (optional)')).toHaveValue(92)
    expect(screen.getByRole('radio', { name: 'Blunt / street-level' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByTestId('dna-preview-card')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Vocals' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Sound & groove' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('Settings displays Storage protection status, usage estimate, and requests persistent storage', async () => {
    const user = userEvent.setup()
    const persistMock = vi.fn().mockResolvedValue(true)
    const persistedMock = vi.fn().mockResolvedValue(false)
    const estimateMock = vi.fn().mockResolvedValue({
      usage: 1_258_291,
      quota: 48_318_382_080,
    })

    const originalStorage = navigator.storage
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persisted: persistedMock,
        persist: persistMock,
        estimate: estimateMock,
      },
    })

    try {
      render(
        <MemoryRouter initialEntries={['/settings']}>
          <App />
        </MemoryRouter>,
      )

      await waitFor(() => {
        expect(screen.getByText('Best-effort')).toBeInTheDocument()
      })
      expect(screen.getByText(/1\.2 MB used of 45 GB quota/i)).toBeInTheDocument()
      expect(
        screen.getByText(/Installing as a PWA helps Chrome keep persistent storage enabled/i),
      ).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Request persistent storage' }))
      await waitFor(() => {
        expect(persistMock).toHaveBeenCalledTimes(1)
        expect(screen.getByText('Persistent')).toBeInTheDocument()
      })
    } finally {
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: originalStorage,
      })
    }
  })

  it('Settings handles missing navigator.storage gracefully', async () => {
    const originalStorage = navigator.storage
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: undefined,
    })

    try {
      render(
        <MemoryRouter initialEntries={['/settings']}>
          <App />
        </MemoryRouter>,
      )

      await waitFor(() => {
        expect(screen.getByTestId('storage-protection-card')).toBeInTheDocument()
      })
      expect(screen.queryByText('Best-effort')).not.toBeInTheDocument()
      expect(screen.queryByText('Persistent')).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Request persistent storage' }),
      ).not.toBeInTheDocument()
    } finally {
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: originalStorage,
      })
    }
  })
})
