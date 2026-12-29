import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Route, Routes, useNavigate } from 'react-router'
import { Check, History, Settings } from 'lucide-react'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NewSongIntake, RescueIntake } from '@/components/IntakeForms'
import { PipelineProgressCard } from '@/components/PipelineProgressCard'
import { PwaUpdateHost } from '@/components/PwaUpdateHost'
import { ResultsWorkspace } from '@/components/ResultsWorkspace'
import {
  ReviewChangesSheet,
  type PendingSongChange,
} from '@/components/ReviewChangesSheet'
import { StorageNudge } from '@/components/StorageNudge'
import { genreById } from '@/data/genreTemplates'
import { isVoiceRegister } from '@/data/voiceRegisters'
import { db, getSettings, resolveFastModel, upsertSession } from '@/db/taglineDb'
import { ApiConnectionScreen } from '@/screens/ApiConnectionScreen'
import { SettingsScreen } from '@/screens/SettingsScreen'
import { HistoryScreen } from '@/screens/HistoryScreen'
import { SongwritingScreen } from '@/screens/SongwritingScreen'
import { InspirationDnaService } from '@/services/inspirationDnaService'
import { buildJudgeRefineMessage, createReviewId, LlmJudge } from '@/services/llmJudge'
import { LyricPipeline } from '@/services/lyricPipeline'
import type { ReviewApplySelection } from '@/components/EvalPanel'
import {
  PipelineCancellationToken,
  PipelineCancelledError,
} from '@/services/nanogptClient'
import { promptEval } from '@/services/promptEval'
import {
  ORIGINAL_PASTE_LABEL,
  UNSAVED_EDITS_LABEL,
  collectSessionReviews,
  createVersionSnapshot,
  dedupeReviews,
  dedupeVersions,
  deleteVersion,
  didVersionsChange,
  getDescriptiveVersionLabel,
  getInitialVersionLabel,
  getReviewForVersion,
  getReviewIdentityKey,
  isSameResultSnapshot,
  keepCurrentOnlyVersion,
  pushVersionSnapshot,
  selectVersionSnapshot,
} from '@/services/versionHistory'
import {
  clearActiveSessionRef,
  clearNewIdea,
  clearRescueIdea,
  loadActiveSessionRef,
  loadActiveTab,
  loadNewIdea,
  loadRescueIdea,
  sanitizeInspirationForStorage,
  saveActiveSessionId,
  saveActiveTab,
  saveBlankSession,
  saveNewIdea,
  saveRescueIdea,
  type StudioTab,
} from '@/services/workspaceState'
import type {
  GenerationResult,
  GenerationSession,
  PipelinePass,
  SongIdea,
  SongVersion,
} from '@/types/tagline'

function createBlankNewIdea(): SongIdea {
  return {
    rawIdea: '',
    realDetails: '',
    voiceRegister: 'auto',
    mode: 'generate',
    titleHint: '',
    referenceVibes: '',
    constraints: '',
    genre: null,
    genreId: null,
    moods: [],
    targetBpm: null,
    inspiration: null,
  }
}

function normalizeNewIdeaSeed(idea: SongIdea): SongIdea {
  const base = createBlankNewIdea()
  const resolvedGenre =
    idea.genreId && typeof idea.genreId === 'string'
      ? (genreById(idea.genreId) ?? idea.genre ?? null)
      : (idea.genre ?? null)
  const sanitized: SongIdea = {
    ...base,
    ...idea,
    mode: 'generate',
    rawIdea: typeof idea.rawIdea === 'string' ? idea.rawIdea : '',
    realDetails: typeof idea.realDetails === 'string' ? idea.realDetails : '',
    voiceRegister: isVoiceRegister(idea.voiceRegister) ? idea.voiceRegister : 'auto',
    titleHint: typeof idea.titleHint === 'string' ? idea.titleHint : '',
    referenceVibes: typeof idea.referenceVibes === 'string' ? idea.referenceVibes : '',
    constraints: typeof idea.constraints === 'string' ? idea.constraints : '',
    genreId: resolvedGenre?.id ?? (typeof idea.genreId === 'string' ? idea.genreId : null),
    genre: resolvedGenre,
    moods: Array.isArray(idea.moods) ? [...idea.moods] : [],
    targetBpm:
      typeof idea.targetBpm === 'number' && Number.isFinite(idea.targetBpm)
        ? idea.targetBpm
        : null,
    inspiration: sanitizeInspirationForStorage(idea.inspiration),
  }
  delete sanitized.isDirectPaste
  return sanitized
}

function createBlankRescueIdea(): SongIdea {
  return {
    rawIdea: '',
    mode: 'rescue',
    rescue: {
      title: '',
      lyrics: '',
      stylePrompt: '',
      excludeStyles: '',
      originalIdea: '',
      creatorNotes: '',
      targetBpm: null,
      preserveStructureStrictly: true,
      tightenVerseLength: false,
      rewriteChorus: false,
      punchUpRhymes: true,
      cutCliches: true,
      remasterStyle: true,
    },
  }
}

function makeSessionId(): string {
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function hasSessionContent(
  result: Pick<GenerationResult, 'title' | 'lyrics' | 'stylePrompt' | 'excludeStyles'>,
): boolean {
  return (
    result.title.trim().length > 0 ||
    result.lyrics.trim().length > 0 ||
    result.stylePrompt.trim().length > 0 ||
    result.excludeStyles.trim().length > 0
  )
}

function createBlankSession(): GenerationSession {
  const now = new Date().toISOString()
  return {
    id: makeSessionId(),
    createdAt: now,
    updatedAt: now,
    idea: {
      rawIdea: '',
      mode: 'generate',
      isDirectPaste: true,
    },
    result: {
      title: '',
      lyrics: '',
      stylePrompt: '',
      excludeStyles: '',
    },
    evalSummary: null,
    versions: [],
    pinned: false,
    tags: [],
  }
}

function loadInitialNewIdea(): SongIdea {
  const saved = loadNewIdea()
  if (!saved) return createBlankNewIdea()
  return {
    ...createBlankNewIdea(),
    ...saved,
    mode: 'generate',
    moods: Array.isArray(saved.moods) ? saved.moods : [],
  }
}

function loadInitialRescueIdea(): SongIdea {
  const saved = loadRescueIdea()
  if (!saved) return createBlankRescueIdea()
  const base = createBlankRescueIdea()
  return {
    ...base,
    ...saved,
    mode: 'rescue',
    rescue: {
      ...base.rescue!,
      ...(saved.rescue ?? {}),
    },
  }
}

export default function App() {
  const navigate = useNavigate()
  const pipeline = useMemo(() => new LyricPipeline(), [])
  const judge = useMemo(() => new LlmJudge(), [])
  const dnaService = useMemo(() => new InspirationDnaService(), [])

  const initialSessionRef = useMemo(() => loadActiveSessionRef(), [])
  const initialBlankSession =
    initialSessionRef?.kind === 'blank' ? initialSessionRef.session : null

  const [activeTab, setActiveTab] = useState<StudioTab>(() => loadActiveTab() ?? 'new')

  // Strictly isolated intake states: opening History into Session never clobbers New Song or Rescue.
  const [newIdea, setNewIdea] = useState<SongIdea>(loadInitialNewIdea)
  const [rescueIdea, setRescueIdea] = useState<SongIdea>(loadInitialRescueIdea)
  const [sessionIdea, setSessionIdea] = useState<SongIdea | null>(
    () => initialBlankSession?.idea ?? null,
  )
  const [activeSession, setActiveSession] = useState<GenerationSession | null>(
    () => initialBlankSession,
  )

  const newIdeaMountedRef = useRef(false)
  const rescueIdeaMountedRef = useRef(false)

  // Undo/redo stacks scoped to the active session
  const [undoStack, setUndoStack] = useState<GenerationResult[]>([])
  const [redoStack, setRedoStack] = useState<GenerationResult[]>([])

  // Pipeline state
  const [running, setRunning] = useState(false)
  const [passes, setPasses] = useState<PipelinePass[]>([])
  const [pipelineMode, setPipelineMode] = useState<'generate' | 'rescue'>('generate')
  const [artifacts, setArtifacts] = useState<Record<string, string>>({})
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [isRecording, setIsRecording] = useState(false)
  const [metronomeToggleSignal, setMetronomeToggleSignal] = useState(0)
  const [pendingChange, setPendingChange] = useState<PendingSongChange | null>(null)
  const [editingFromSessionId, setEditingFromSessionId] = useState<string | null>(null)

  const cancelRef = useRef<PipelineCancellationToken | null>(null)

  // Persist active tab immediately on switch.
  useEffect(() => {
    saveActiveTab(activeTab)
  }, [activeTab])

  // Persist New Song & Rescue drafts (debounced) without clobbering on initial mount.
  useEffect(() => {
    if (!newIdeaMountedRef.current) {
      newIdeaMountedRef.current = true
      return
    }
    const isEmpty =
      !newIdea.rawIdea.trim() &&
      !(newIdea.realDetails ?? '').trim() &&
      (!newIdea.voiceRegister || newIdea.voiceRegister === 'auto') &&
      !(newIdea.titleHint ?? '').trim() &&
      !(newIdea.referenceVibes ?? '').trim() &&
      !(newIdea.constraints ?? '').trim() &&
      !newIdea.genreId &&
      !newIdea.genre &&
      (newIdea.moods?.length ?? 0) === 0 &&
      (newIdea.targetBpm === null || newIdea.targetBpm === undefined) &&
      !newIdea.inspiration
    if (isEmpty) {
      clearNewIdea()
    } else {
      saveNewIdea(newIdea)
    }
  }, [newIdea])

  useEffect(() => {
    if (!rescueIdeaMountedRef.current) {
      rescueIdeaMountedRef.current = true
      return
    }
    const r = rescueIdea.rescue
    const isEmpty =
      !rescueIdea.rawIdea.trim() &&
      !(r?.title ?? '').trim() &&
      !(r?.lyrics ?? '').trim() &&
      !(r?.stylePrompt ?? '').trim() &&
      !(r?.excludeStyles ?? '').trim() &&
      !(r?.originalIdea ?? '').trim() &&
      !(r?.creatorNotes ?? '').trim() &&
      (r?.targetBpm === null || r?.targetBpm === undefined) &&
      (rescueIdea.targetBpm === null || rescueIdea.targetBpm === undefined)
    if (isEmpty) {
      clearRescueIdea()
    } else {
      saveRescueIdea(rescueIdea)
    }
  }, [rescueIdea])

  // Hydrate saved activeSessionId from Dexie on startup; fall back cleanly if deleted.
  useEffect(() => {
    if (initialSessionRef?.kind !== 'saved') return
    let active = true
    void (async () => {
      try {
        const stored = await db.sessions.get(initialSessionRef.sessionId)
        if (!active) return
        if (!stored) {
          clearActiveSessionRef()
          return
        }
        const rawVersions = stored.versions ?? []
        const cleanedVersions = dedupeVersions(rawVersions)
        const normalized = didVersionsChange(rawVersions, cleanedVersions)
          ? { ...stored, versions: cleanedVersions }
          : stored
        setSessionIdea(normalized.idea)
        setActiveSession(normalized)
      } catch {
        if (active) clearActiveSessionRef()
      }
    })()
    return () => {
      active = false
    }
  }, [initialSessionRef])

  // Desktop keyboard shortcuts: Alt+1..4 switches tabs, "m" toggles metronome in Songwriting.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      const isTyping =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable)

      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        if (event.key === '1') {
          event.preventDefault()
          setActiveTab('new')
        } else if (event.key === '2') {
          event.preventDefault()
          setActiveTab('rescue')
        } else if (event.key === '3') {
          event.preventDefault()
          setActiveTab('songwriting')
        } else if (event.key === '4') {
          event.preventDefault()
          setActiveTab('session')
        }
        return
      }

      if (!isTyping && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key.toLowerCase() === 'm' && activeTab === 'songwriting') {
          event.preventDefault()
          setMetronomeToggleSignal((n) => n + 1)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeTab])

  const persistSession = useCallback(async (session: GenerationSession) => {
    try {
      await upsertSession(session)
      saveActiveSessionId(session.id)
    } catch {
      // keep UI responsive even if storage quota is tight
    }
  }, [])

  const flushCurrentSession = useCallback(async () => {
    if (!activeSession) return
    if (
      !hasSessionContent(activeSession.result) &&
      (activeSession.versions?.length ?? 0) === 0
    ) {
      return
    }
    await persistSession(activeSession)
  }, [activeSession, persistSession])

  async function handleNewBlankSession(): Promise<void> {
    await flushCurrentSession()
    const blank = createBlankSession()
    setSessionIdea(blank.idea)
    setActiveSession(blank)
    setUndoStack([])
    setRedoStack([])
    setPasses([])
    setPendingChange(null)
    setEditingFromSessionId(null)
    setErrorMsg(null)
    clearActiveSessionRef()
    setActiveTab('session')
  }

  async function handleOpenRescueInSession(): Promise<void> {
    const rescue = rescueIdea.rescue
    const title = (rescue?.title ?? '').trim()
    const lyrics = rescue?.lyrics ?? ''
    const stylePrompt = rescue?.stylePrompt ?? ''
    const excludeStyles = rescue?.excludeStyles ?? ''
    if (!lyrics.trim() && !stylePrompt.trim()) return

    await flushCurrentSession()

    const now = new Date().toISOString()
    const ideaSnapshot: SongIdea = {
      ...rescueIdea,
      mode: 'rescue',
      isDirectPaste: true,
      rawIdea:
        rescue?.originalIdea ||
        rescue?.creatorNotes ||
        title ||
        rescueIdea.rawIdea ||
        'Direct Suno paste',
      rescue: {
        ...rescue,
        title,
        lyrics,
        stylePrompt,
        excludeStyles,
      },
    }
    const result: GenerationResult = {
      title,
      lyrics,
      stylePrompt,
      excludeStyles,
    }
    const initialVersion = createVersionSnapshot({
      result,
      label: ORIGINAL_PASTE_LABEL,
      source: 'edit',
      createdAt: now,
    })
    const session: GenerationSession = {
      id: makeSessionId(),
      createdAt: now,
      updatedAt: now,
      idea: ideaSnapshot,
      result,
      evalSummary: promptEval.evaluateResult(result),
      versions: [initialVersion],
      pinned: false,
      tags: [],
    }

    setSessionIdea(ideaSnapshot)
    setActiveSession(session)
    setUndoStack([])
    setRedoStack([])
    setPasses([])
    setPendingChange(null)
    setEditingFromSessionId(null)
    setErrorMsg(null)
    setActiveTab('session')
    await persistSession(session)
  }

  async function runPipeline(params: {
    mode: 'generate' | 'rescue'
    idea: SongIdea
    resumeFromPassId?: string | null
    existingArtifacts?: Record<string, string>
    reviewAgainstActive?: boolean
    startFresh?: boolean
  }): Promise<void> {
    if (running) return
    const isResume = Boolean(params.resumeFromPassId)
    const shouldStartFresh =
      Boolean(params.startFresh) && !isResume && !params.reviewAgainstActive

    if (shouldStartFresh) {
      await flushCurrentSession()
      setActiveSession(null)
      setSessionIdea(null)
      setUndoStack([])
      setRedoStack([])
      setPendingChange(null)
      setEditingFromSessionId(null)
      setPasses([])
      clearActiveSessionRef()
    }

    setErrorMsg(null)
    setRunning(true)
    setPipelineMode(params.mode)
    setActiveTab('session')

    const token = new PipelineCancellationToken()
    cancelRef.current = token
    const baseArtifacts = isResume ? { ...(params.existingArtifacts ?? artifacts) } : {}
    if (!isResume) setArtifacts({})

    try {
      const result =
        params.mode === 'rescue'
          ? await pipeline.rescue({
              input: params.idea.rescue ?? { lyrics: '' },
              resumeFromPassId: params.resumeFromPassId,
              existingArtifacts: baseArtifacts,
              cancelToken: token,
              onProgress: (p) => setPasses(p),
              onArtifacts: (a) => setArtifacts(a),
            })
          : await pipeline.generate({
              idea: params.idea,
              resumeFromPassId: params.resumeFromPassId,
              existingArtifacts: baseArtifacts,
              cancelToken: token,
              onProgress: (p) => setPasses(p),
              onArtifacts: (a) => setArtifacts(a),
            })

      const shouldReview =
        !shouldStartFresh &&
        Boolean(activeSession) &&
        (Boolean(params.reviewAgainstActive) ||
          (editingFromSessionId !== null && editingFromSessionId === activeSession?.id))

      if (shouldReview && activeSession) {
        setEditingFromSessionId(null)
        setPendingChange({
          id: `chg_${Date.now()}`,
          label: params.mode === 'rescue' ? 'Re-rescue draft' : 'Regenerated draft',
          source: params.mode === 'rescue' ? 'rescue' : 'initial',
          baseResult: activeSession.result,
          proposedResult: result,
          proposedIdea: params.idea,
          summary: result.notes || undefined,
        })
      } else {
        setEditingFromSessionId(null)
        const now = new Date().toISOString()
        const evalSummary = promptEval.evaluateResult(result)
        const initialVersion = createVersionSnapshot({
          result,
          label: params.mode === 'rescue' ? 'Initial Rescue' : 'Initial Draft',
          source: params.mode === 'rescue' ? 'rescue' : 'initial',
          createdAt: now,
        })

        const session: GenerationSession = {
          id: makeSessionId(),
          createdAt: now,
          updatedAt: now,
          idea: params.idea,
          result,
          evalSummary,
          versions: [initialVersion],
          ...(result.draftingModel ? { draftingModel: result.draftingModel } : {}),
          pinned: false,
          tags: params.mode === 'rescue' ? ['rescue'] : [],
        }

        setSessionIdea(params.idea)
        setActiveSession(session)
        setUndoStack([])
        setRedoStack([])
        await persistSession(session)
      }
    } catch (err) {
      if (err instanceof PipelineCancelledError) {
        setErrorMsg('Generation stopped. You can resume from the cancelled pass anytime.')
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Pipeline failed.')
      }
    } finally {
      cancelRef.current = null
      setRunning(false)
    }
  }

  function handleCancelPipeline(): void {
    cancelRef.current?.cancel()
  }

  function handleResumePipeline(passId: string): void {
    const idea = pipelineMode === 'rescue' ? rescueIdea : newIdea
    void runPipeline({
      mode: pipelineMode,
      idea,
      resumeFromPassId: passId,
      existingArtifacts: artifacts,
    })
  }

  function handleOpenSession(session: GenerationSession): void {
    const rawVersions = session.versions ?? []
    const cleanedVersions = dedupeVersions(rawVersions)
    const normalizedSession = didVersionsChange(rawVersions, cleanedVersions)
      ? { ...session, versions: cleanedVersions }
      : session
    if (normalizedSession !== session) {
      void persistSession(normalizedSession)
    }
    setSessionIdea(normalizedSession.idea)
    setActiveSession(normalizedSession)
    saveActiveSessionId(normalizedSession.id)
    setUndoStack([])
    setRedoStack([])
    setPasses([])
    setPendingChange(null)
    setEditingFromSessionId(null)
    setErrorMsg(null)
    setActiveTab('session')
    navigate('/')
  }

  function handleReusePrompt(idea: SongIdea, fromActiveSession = false): void {
    if (fromActiveSession && activeSession) {
      setEditingFromSessionId(activeSession.id)
    } else {
      setEditingFromSessionId(null)
    }
    if (idea.mode === 'rescue' || idea.rescue) {
      const nextRescue: SongIdea = {
        ...createBlankRescueIdea(),
        ...idea,
        mode: 'rescue',
        rescue: {
          ...createBlankRescueIdea().rescue!,
          ...(idea.rescue ?? {}),
        },
      }
      setRescueIdea(nextRescue)
      saveRescueIdea(nextRescue, { immediate: true })
      setActiveTab('rescue')
    } else {
      const nextIdea = normalizeNewIdeaSeed(idea)
      setNewIdea(nextIdea)
      saveNewIdea(nextIdea, { immediate: true })
      setActiveTab('new')
    }
    navigate('/')
  }

  async function handleFullClearNewAndSession(): Promise<void> {
    await flushCurrentSession()
    clearNewIdea()
    setNewIdea(createBlankNewIdea())
    setActiveSession(null)
    setSessionIdea(null)
    setUndoStack([])
    setRedoStack([])
    setPasses([])
    setPendingChange(null)
    setEditingFromSessionId(null)
    setErrorMsg(null)
    clearActiveSessionRef()
  }

  function updateActiveResult(
    nextResult: GenerationResult,
    snapshot?: { label: string; source: SongVersion['source'] },
  ): void {
    if (!activeSession) return
    const prevResult = activeSession.result
    setUndoStack((s) => [...s.slice(-19), prevResult])
    setRedoStack([])

    const now = new Date().toISOString()
    let versions = activeSession.versions ?? []
    if (snapshot) {
      versions = pushVersionSnapshot(
        versions,
        createVersionSnapshot({
          result: nextResult,
          label: snapshot.label,
          source: snapshot.source,
          createdAt: now,
        }),
      )
    }

    const updated: GenerationSession = {
      ...activeSession,
      updatedAt: now,
      idea: sessionIdea ?? activeSession.idea,
      result: nextResult,
      evalSummary: promptEval.evaluateResult(nextResult),
      versions,
    }
    setActiveSession(updated)
    if (hasSessionContent(updated.result) || (updated.versions?.length ?? 0) > 0) {
      saveBlankSession(updated)
      void persistSession(updated)
    } else if (updated.idea.isDirectPaste) {
      clearActiveSessionRef()
    }
  }

  function handleUndo(): void {
    if (!activeSession || undoStack.length === 0) return
    const prev = undoStack[undoStack.length - 1]
    setUndoStack((s) => s.slice(0, -1))
    setRedoStack((s) => [...s, activeSession.result])
    const updated: GenerationSession = {
      ...activeSession,
      updatedAt: new Date().toISOString(),
      result: prev,
      evalSummary: promptEval.evaluateResult(prev),
    }
    setActiveSession(updated)
    void persistSession(updated)
  }

  function handleRedo(): void {
    if (!activeSession || redoStack.length === 0) return
    const next = redoStack[redoStack.length - 1]
    setRedoStack((s) => s.slice(0, -1))
    setUndoStack((s) => [...s, activeSession.result])
    const updated: GenerationSession = {
      ...activeSession,
      updatedAt: new Date().toISOString(),
      result: next,
      evalSummary: promptEval.evaluateResult(next),
    }
    setActiveSession(updated)
    void persistSession(updated)
  }

  function handleSelectVersion(version: SongVersion): void {
    if (!activeSession) return
    const { nextResult, nextVersions, changed } = selectVersionSnapshot({
      currentResult: activeSession.result,
      versions: activeSession.versions ?? [],
      selectedVersion: version,
      now: new Date().toISOString(),
    })
    if (!changed) return

    setUndoStack((s) => [...s.slice(-19), activeSession.result])
    setRedoStack([])
    const updated: GenerationSession = {
      ...activeSession,
      updatedAt: new Date().toISOString(),
      result: nextResult,
      evalSummary: promptEval.evaluateResult(nextResult),
      versions: nextVersions,
    }
    setActiveSession(updated)
    void persistSession(updated)
  }

  function handleDeleteVersion(versionId: string): void {
    if (!activeSession) return
    const currentVersions = activeSession.versions ?? []
    if (currentVersions.length <= 1) return
    const nextVersions = deleteVersion(currentVersions, versionId)
    if (nextVersions.length === currentVersions.length) return
    const updated: GenerationSession = {
      ...activeSession,
      updatedAt: new Date().toISOString(),
      versions: nextVersions,
    }
    setActiveSession(updated)
    void persistSession(updated)
  }

  function handleKeepCurrentOnlyVersion(): void {
    if (!activeSession) return
    const currentVersions = activeSession.versions ?? []
    const nextVersions = keepCurrentOnlyVersion(
      currentVersions,
      activeSession.result,
      new Date().toISOString(),
    )
    const updated: GenerationSession = {
      ...activeSession,
      updatedAt: new Date().toISOString(),
      versions: nextVersions,
    }
    setActiveSession(updated)
    void persistSession(updated)
  }

  function handleAcceptPendingChange(change: PendingSongChange): void {
    if (change.onApply) {
      change.onApply(change)
      setPendingChange(null)
      return
    }
    if (!activeSession) {
      setPendingChange(null)
      return
    }
    const now = new Date().toISOString()
    const prevResult = activeSession.result
    setUndoStack((s) => [...s.slice(-19), prevResult])
    setRedoStack([])

    let nextVersions = activeSession.versions ?? []
    if (nextVersions.length === 0) {
      const initialSnap = createVersionSnapshot({
        result: prevResult,
        label: getInitialVersionLabel(activeSession.idea),
        source: activeSession.idea.mode === 'rescue' ? 'rescue' : 'initial',
        createdAt: activeSession.createdAt || now,
      })
      nextVersions = pushVersionSnapshot(nextVersions, initialSnap)
    } else if (
      !nextVersions.some((v) => isSameResultSnapshot(v, prevResult))
    ) {
      const unsavedSnap = createVersionSnapshot({
        result: prevResult,
        label: UNSAVED_EDITS_LABEL,
        source: 'edit',
        createdAt: now,
      })
      nextVersions = pushVersionSnapshot(nextVersions, unsavedSnap)
    }

    const prevVersion =
      nextVersions.find((v) => isSameResultSnapshot(v, prevResult)) ?? null
    const allReviews = collectSessionReviews(
      prevResult.llmJudge,
      activeSession.reviewHistory,
    )

    let nextReviewHistory = activeSession.reviewHistory ?? []
    let stampedSourceReviewId = change.sourceReviewId

    if (change.fromAiReview) {
      const matchedReview =
        (change.sourceReviewId
          ? allReviews.find((r) => r.id === change.sourceReviewId)
          : null) ??
        (prevVersion ? getReviewForVersion(allReviews, prevVersion.id) : null) ??
        prevResult.llmJudge ??
        null

      if (matchedReview) {
        const appliedReview = {
          ...matchedReview,
          id: matchedReview.id ?? createReviewId(),
          reviewedAt: matchedReview.reviewedAt ?? matchedReview.ranAt,
          reviewedVersionId: matchedReview.reviewedVersionId ?? prevVersion?.id,
          reviewedVersionLabel: matchedReview.reviewedVersionLabel ?? prevVersion?.label,
          appliedAt: now,
        }
        stampedSourceReviewId = appliedReview.id
        const appliedKey = getReviewIdentityKey(appliedReview)
        nextReviewHistory = dedupeReviews(
          [
            appliedReview,
            ...allReviews.filter((r) => getReviewIdentityKey(r) !== appliedKey),
          ],
          10,
        )
      }
    } else if (prevResult.llmJudge) {
      const archivedPrev = {
        ...prevResult.llmJudge,
        id: prevResult.llmJudge.id ?? createReviewId(),
        reviewedAt: prevResult.llmJudge.reviewedAt ?? prevResult.llmJudge.ranAt,
        reviewedVersionId: prevResult.llmJudge.reviewedVersionId ?? prevVersion?.id,
        reviewedVersionLabel: prevResult.llmJudge.reviewedVersionLabel ?? prevVersion?.label,
      }
      nextReviewHistory = dedupeReviews([archivedPrev, ...nextReviewHistory], 10)
    }

    const nextResult: GenerationResult = {
      ...change.proposedResult,
      llmJudge: null,
    }

    const appliedVersion = createVersionSnapshot({
      result: nextResult,
      label: getDescriptiveVersionLabel(change.label),
      source: change.source,
      createdAt: now,
      sourceReviewId: change.fromAiReview ? stampedSourceReviewId : undefined,
    })
    nextVersions = pushVersionSnapshot(nextVersions, appliedVersion)

    const nextIdea = change.proposedIdea ?? sessionIdea ?? activeSession.idea
    setSessionIdea(nextIdea)

    const updated: GenerationSession = {
      ...activeSession,
      updatedAt: now,
      idea: nextIdea,
      result: nextResult,
      evalSummary: promptEval.evaluateResult(nextResult),
      reviewHistory: nextReviewHistory,
      versions: nextVersions,
      ...(change.source === 'initial' || change.source === 'rescue'
        ? {
            draftingModel:
              change.proposedResult.draftingModel ?? activeSession.draftingModel,
          }
        : {}),
    }
    setActiveSession(updated)
    setPendingChange(null)
    void persistSession(updated)
  }

  function handleRejectPendingChange(): void {
    setPendingChange(null)
  }

  async function handleRunJudge(): Promise<void> {
    if (!activeSession || busyAction) return
    setBusyAction('judge')
    setErrorMsg(null)
    try {
      const judged = await judge.judge({
        result: activeSession.result,
        idea: activeSession.idea,
      })
      const MAX_REVIEW_HISTORY = 10
      const now = new Date().toISOString()

      let nextVersions = activeSession.versions ?? []
      if (nextVersions.length === 0 && hasSessionContent(activeSession.result)) {
        nextVersions = [
          createVersionSnapshot({
            result: activeSession.result,
            label: getInitialVersionLabel(activeSession.idea),
            source: activeSession.idea.mode === 'rescue' ? 'rescue' : 'initial',
            createdAt: activeSession.createdAt || now,
          }),
        ]
      }
      const activeVersion =
        nextVersions.find((v) => isSameResultSnapshot(v, activeSession.result)) ?? null

      const newReview = {
        id: judged.id ?? createReviewId(),
        score: judged.score,
        maxScore: judged.maxScore,
        summary: judged.summary,
        strengths: judged.strengths,
        fixes: judged.fixes,
        ...(judged.styleRewrite ? { styleRewrite: judged.styleRewrite } : {}),
        ...(judged.excludeRewrite ? { excludeRewrite: judged.excludeRewrite } : {}),
        ...(judged.titleSuggestions && judged.titleSuggestions.length > 0
          ? { titleSuggestions: judged.titleSuggestions }
          : {}),
        ranAt: judged.ranAt,
        reviewedAt: judged.reviewedAt ?? judged.ranAt,
        ...(activeVersion
          ? {
              reviewedVersionId: activeVersion.id,
              reviewedVersionLabel: activeVersion.label,
            }
          : {}),
      }

      const prevJudge = activeSession.result.llmJudge
      const newReviewKey = getReviewIdentityKey(newReview)
      const nextReviewHistory = dedupeReviews(
        [
          ...(prevJudge ? [prevJudge] : []),
          ...(activeSession.reviewHistory ?? []),
        ].filter((r) => getReviewIdentityKey(r) !== newReviewKey),
        MAX_REVIEW_HISTORY,
      )

      const nextResult: GenerationResult = {
        ...activeSession.result,
        llmJudge: newReview,
      }
      const updated: GenerationSession = {
        ...activeSession,
        updatedAt: now,
        idea: sessionIdea ?? activeSession.idea,
        result: nextResult,
        evalSummary: promptEval.evaluateResult(nextResult),
        reviewHistory: nextReviewHistory,
        versions: nextVersions,
      }
      setActiveSession(updated)
      if (hasSessionContent(updated.result) || (updated.versions?.length ?? 0) > 0) {
        saveBlankSession(updated)
        void persistSession(updated)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI Review failed.')
    } finally {
      setBusyAction(null)
    }
  }

  function handleUpdateSessionMeta(
    patch: Partial<Pick<GenerationSession, 'tags'>>,
  ): void {
    if (!activeSession) return
    const updated: GenerationSession = {
      ...activeSession,
      ...patch,
      updatedAt: new Date().toISOString(),
    }
    setActiveSession(updated)
    if (hasSessionContent(updated.result) || (updated.versions?.length ?? 0) > 0) {
      saveBlankSession(updated)
      void persistSession(updated)
    } else if (updated.idea.isDirectPaste) {
      clearActiveSessionRef()
    }
  }

  function handleSendDraftToRescue(payload: {
    title: string
    lyrics: string
    targetGenreMood?: string
    bpm: number | null
  }): void {
    setRescueIdea((prev) => ({
      ...prev,
      mode: 'rescue',
      rawIdea: payload.title || prev.rawIdea || 'Lyric Rescue',
      targetBpm: payload.bpm,
      rescue: {
        ...prev.rescue,
        title: payload.title,
        lyrics: payload.lyrics,
        stylePrompt: payload.targetGenreMood?.trim()
          ? payload.targetGenreMood.trim()
          : prev.rescue?.stylePrompt ?? '',
        targetBpm: payload.bpm,
        preserveStructureStrictly: prev.rescue?.preserveStructureStrictly ?? true,
        tightenVerseLength: prev.rescue?.tightenVerseLength ?? false,
        rewriteChorus: prev.rescue?.rewriteChorus ?? false,
        punchUpRhymes: prev.rescue?.punchUpRhymes ?? true,
        cutCliches: prev.rescue?.cutCliches ?? true,
        remasterStyle: prev.rescue?.remasterStyle ?? true,
      },
    }))
    setActiveTab('rescue')
  }

  async function handleOpenDraftInSession(payload: {
    title: string
    lyrics: string
    targetGenreMood?: string
    bpm: number | null
  }): Promise<void> {
    const title = payload.title.trim()
    const lyrics = payload.lyrics
    const stylePrompt = payload.targetGenreMood?.trim() ?? ''
    if (!lyrics.trim() && !stylePrompt) return

    await flushCurrentSession()

    const now = new Date().toISOString()
    const ideaSnapshot: SongIdea = {
      rawIdea: title || 'Songwriting draft',
      mode: 'rescue',
      isDirectPaste: true,
      targetBpm: payload.bpm,
      rescue: {
        title,
        lyrics,
        stylePrompt,
        excludeStyles: '',
        targetBpm: payload.bpm,
        preserveStructureStrictly: true,
        tightenVerseLength: false,
        rewriteChorus: false,
        punchUpRhymes: true,
        cutCliches: true,
        remasterStyle: true,
      },
    }
    const result: GenerationResult = {
      title,
      lyrics,
      stylePrompt,
      excludeStyles: '',
    }
    const initialVersion = createVersionSnapshot({
      result,
      label: ORIGINAL_PASTE_LABEL,
      source: 'edit',
      createdAt: now,
    })
    const session: GenerationSession = {
      id: makeSessionId(),
      createdAt: now,
      updatedAt: now,
      idea: ideaSnapshot,
      result,
      evalSummary: promptEval.evaluateResult(result),
      versions: [initialVersion],
      pinned: false,
      tags: [],
    }

    setSessionIdea(ideaSnapshot)
    setActiveSession(session)
    setUndoStack([])
    setRedoStack([])
    setPasses([])
    setPendingChange(null)
    setEditingFromSessionId(null)
    setErrorMsg(null)
    setActiveTab('session')
    await persistSession(session)
  }

  async function handleRefineWholeSong(
    message: string,
    label = 'Refine whole song',
  ): Promise<string> {
    if (!activeSession) return ''
    setBusyAction('chat')
    setErrorMsg(null)
    try {
      const { reply, proposedResult, titleSuggestions } = await pipeline.refineWholeSong({
        result: activeSession.result,
        message,
        voiceRegister: activeSession.idea.voiceRegister,
        realDetails: activeSession.idea.realDetails,
        targetBpm: activeSession.idea.targetBpm,
        inspiration: activeSession.idea.inspiration,
        referenceVibes: activeSession.idea.referenceVibes,
        genreLabel: activeSession.idea.genre?.label,
        styleSeed: activeSession.idea.genre?.styleSeed,
        moods: activeSession.idea.moods,
      })
      if (proposedResult) {
        setPendingChange({
          id: `chg_${Date.now()}`,
          label,
          source: 'refine',
          baseResult: activeSession.result,
          proposedResult,
          titleSuggestions,
          summary: reply,
        })
      }
      return reply
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Whole-song refinement failed.'
      setErrorMsg(msg)
      throw err
    } finally {
      setBusyAction(null)
    }
  }

  async function handleApplyReviewSelection(selection: ReviewApplySelection): Promise<void> {
    if (!activeSession || busyAction) return
    const { fixes, styleRewrite, excludeRewrite, pickedTitle, titleSuggestions, sourceReviewId } = selection

    // Direct field-only selection (no lyric rewrite needed) -> open ReviewChangesSheet immediately.
    if (fixes.length === 0) {
      const proposedResult: GenerationResult = {
        ...activeSession.result,
        ...(styleRewrite ? { stylePrompt: styleRewrite } : {}),
        ...(excludeRewrite ? { excludeStyles: excludeRewrite } : {}),
        ...(pickedTitle ? { title: pickedTitle } : {}),
      }
      setPendingChange({
        id: `review_${Date.now()}`,
        label: 'AI Review edits',
        source: 'refine',
        fromAiReview: true,
        sourceReviewId,
        baseResult: activeSession.result,
        proposedResult,
        titleSuggestions: pickedTitle ? titleSuggestions : undefined,
        summary: 'Review your selected AI Review updates before applying.',
      })
      return
    }

    setBusyAction('chat')
    setErrorMsg(null)
    try {
      const message = buildJudgeRefineMessage(fixes)
      const { reply, proposedResult } = await pipeline.refineWholeSong({
        result: activeSession.result,
        message,
        voiceRegister: activeSession.idea.voiceRegister,
        realDetails: activeSession.idea.realDetails,
        targetBpm: activeSession.idea.targetBpm,
        inspiration: activeSession.idea.inspiration,
        referenceVibes: activeSession.idea.referenceVibes,
        genreLabel: activeSession.idea.genre?.label,
        styleSeed: activeSession.idea.genre?.styleSeed,
        moods: activeSession.idea.moods,
      })
      const baseProposed = proposedResult ?? activeSession.result
      const merged: GenerationResult = {
        ...baseProposed,
        ...(styleRewrite ? { stylePrompt: styleRewrite } : {}),
        ...(excludeRewrite ? { excludeStyles: excludeRewrite } : {}),
        ...(pickedTitle ? { title: pickedTitle } : {}),
      }
      const changed =
        merged.title !== activeSession.result.title ||
        merged.lyrics !== activeSession.result.lyrics ||
        merged.stylePrompt !== activeSession.result.stylePrompt ||
        merged.excludeStyles !== activeSession.result.excludeStyles
      if (changed) {
        setPendingChange({
          id: `review_${Date.now()}`,
          label: 'AI Review edits',
          source: 'refine',
          fromAiReview: true,
          sourceReviewId,
          baseResult: activeSession.result,
          proposedResult: merged,
          titleSuggestions: pickedTitle ? titleSuggestions : undefined,
          summary: reply,
        })
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Applying AI Review suggestions failed.')
    } finally {
      setBusyAction(null)
    }
  }

  const studioShell = (
    <div className="min-h-dvh bg-ink text-text px-3.5 py-3.5 sm:px-6 sm:py-5 pb-16">
      <div className="mx-auto max-w-2xl space-y-4">
        {/* Compact single-row header */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full bg-amber shrink-0"
            />
            <span className="font-display text-lg font-bold tracking-tight text-text leading-none">
              Tagline
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              to="/history"
              aria-label="History"
              title="History"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text hover:border-text-muted transition-colors"
            >
              <History className="h-4 w-4" />
            </Link>
            <Link
              to="/settings"
              aria-label="Settings"
              title="Settings"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text hover:border-text-muted transition-colors"
            >
              <Settings className="h-4 w-4" />
            </Link>
          </div>
        </header>

        {/* Sleek single-row rounded segmented pill bar */}
        <nav
          aria-label="Workspace mode"
          className="grid grid-cols-4 gap-0.5 rounded-full border border-line bg-ink-elevated p-1"
        >
          {(
            [
              { id: 'new', label: 'New' },
              { id: 'rescue', label: 'Rescue' },
              { id: 'songwriting', label: 'Write' },
              { id: 'session', label: 'Session' },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center justify-center gap-1 rounded-full px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-mint text-ink font-semibold'
                    : 'text-text-muted hover:text-text'
                }`}
              >
                {active && <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" />}
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-xs text-danger"
          >
            {errorMsg}
          </div>
        )}

        <StorageNudge />

        {activeTab === 'new' && (
          <ErrorBoundary label="New Song" resetKey="new">
            <NewSongIntake
              idea={newIdea}
              onChange={setNewIdea}
              hasActiveSession={Boolean(activeSession)}
              onReset={() => void handleFullClearNewAndSession()}
              running={running}
              onProposeChange={setPendingChange}
              onSubmit={() =>
                void runPipeline({ mode: 'generate', idea: newIdea, startFresh: true })
              }
              onExtractDna={async ({ artist, song, lyricsExcerpt }) => {
                const settings = await getSettings()
                return dnaService.extract({
                  artist,
                  song,
                  lyricsExcerpt,
                  model: resolveFastModel(settings),
                })
              }}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'rescue' && (
          <ErrorBoundary label="Lyric Rescue" resetKey="rescue">
            <RescueIntake
              idea={rescueIdea}
              onChange={setRescueIdea}
              running={running}
              onProposeChange={setPendingChange}
              onSubmit={() => void runPipeline({ mode: 'rescue', idea: rescueIdea })}
              onOpenInSession={() => void handleOpenRescueInSession()}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'songwriting' && (
          <ErrorBoundary label="Songwriting Studio" resetKey="songwriting">
            <SongwritingScreen
              onRecordingChange={setIsRecording}
              metronomeToggleSignal={metronomeToggleSignal}
              onProposeChange={setPendingChange}
              onSendToRescue={handleSendDraftToRescue}
              onOpenInSession={(payload) => void handleOpenDraftInSession(payload)}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'session' && (
          <ErrorBoundary label="Session" resetKey={activeSession?.id ?? 'none'}>
            <div className="space-y-4">
              {passes.length > 0 && (
                <PipelineProgressCard
                  passes={passes}
                  running={running}
                  onCancel={handleCancelPipeline}
                  onResume={handleResumePipeline}
                />
              )}

              {activeSession ? (
                <ResultsWorkspace
                  session={activeSession}
                  onUpdateResult={updateActiveResult}
                  onUpdateMeta={handleUpdateSessionMeta}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  canUndo={undoStack.length > 0}
                  canRedo={redoStack.length > 0}
                  onSelectVersion={handleSelectVersion}
                  onDeleteVersion={handleDeleteVersion}
                  onKeepCurrentOnly={handleKeepCurrentOnlyVersion}
                  onRunJudge={handleRunJudge}
                  onRefineWholeSong={handleRefineWholeSong}
                  onApplyReviewSelection={handleApplyReviewSelection}
                  onProposeChange={setPendingChange}
                  onRegeneratePrompt={(idea) => {
                    const mode = idea.mode === 'rescue' || idea.rescue ? 'rescue' : 'generate'
                    void runPipeline({ mode, idea, reviewAgainstActive: true })
                  }}
                  onEditAsNewIdea={(idea) => handleReusePrompt(idea, true)}
                  onNewBlankSession={() => void handleNewBlankSession()}
                  busyAction={busyAction}
                />
              ) : running ? (
                <section
                  aria-label="Generating new song"
                  className="rounded-xl border border-line bg-ink-elevated p-6 text-center space-y-2"
                >
                  <h2 className="font-display text-lg font-semibold text-text">
                    {pipelineMode === 'rescue'
                      ? 'Rescuing your song…'
                      : 'Generating your new song…'}
                  </h2>
                  <p className="text-sm text-text-muted">
                    Lyrics, style, and title will appear here when complete.
                  </p>
                </section>
              ) : (
                <section className="rounded-xl border border-line bg-ink-elevated p-6 text-center space-y-3">
                  <h2 className="font-display text-xl font-semibold text-text">No Active Session</h2>
                  <p className="text-sm text-text-muted">
                    Generate a song, run Lyric Rescue, or open a saved session from History.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleNewBlankSession()}
                      className="studio-btn-primary text-xs"
                    >
                      New blank session
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('new')}
                      className="studio-btn-outline text-xs"
                    >
                      {passes.length > 0 ? 'Back to New' : 'New Song'}
                    </button>
                    <Link to="/history" className="studio-btn-outline text-xs">
                      Open History
                    </Link>
                  </div>
                </section>
              )}
            </div>
          </ErrorBoundary>
        )}
      </div>
    </div>
  )

  return (
    <ErrorBoundary label="Tagline">
      <Routes>
        <Route
          path="/settings"
          element={
            <ErrorBoundary label="Settings" resetKey="settings">
              <SettingsScreen />
            </ErrorBoundary>
          }
        />
        <Route
          path="/settings/api"
          element={
            <ErrorBoundary label="API & connection" resetKey="settings-api">
              <ApiConnectionScreen />
            </ErrorBoundary>
          }
        />
        <Route
          path="/history"
          element={
            <ErrorBoundary label="History" resetKey="history">
              <HistoryScreen
                onOpenSession={handleOpenSession}
                onReusePrompt={handleReusePrompt}
              />
            </ErrorBoundary>
          }
        />
        <Route path="*" element={studioShell} />
      </Routes>
      <ReviewChangesSheet
        change={pendingChange}
        onAccept={handleAcceptPendingChange}
        onReject={handleRejectPendingChange}
      />
      <PwaUpdateHost suppressed={running || isRecording} />
    </ErrorBoundary>
  )
}
