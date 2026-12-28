import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Route, Routes, useNavigate } from 'react-router'
import { History, Music2, PenTool, Settings, Sparkles, Wand2 } from 'lucide-react'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NewSongIntake, RescueIntake } from '@/components/IntakeForms'
import { PipelineProgressCard } from '@/components/PipelineProgressCard'
import { PwaUpdateHost } from '@/components/PwaUpdateHost'
import { ResultsWorkspace } from '@/components/ResultsWorkspace'
import { StorageNudge } from '@/components/StorageNudge'
import { getSettings, resolveFastModel, upsertSession } from '@/db/taglineDb'
import { SettingsScreen } from '@/screens/SettingsScreen'
import { HistoryScreen } from '@/screens/HistoryScreen'
import { SongwritingScreen } from '@/screens/SongwritingScreen'
import { InspirationDnaService } from '@/services/inspirationDnaService'
import { LlmJudge } from '@/services/llmJudge'
import { LyricPipeline } from '@/services/lyricPipeline'
import {
  PipelineCancellationToken,
  PipelineCancelledError,
} from '@/services/nanogptClient'
import { promptEval } from '@/services/promptEval'
import {
  applyVersionToResult,
  createVersionSnapshot,
  pushVersionSnapshot,
} from '@/services/versionHistory'
import type {
  GenerationResult,
  GenerationSession,
  PipelinePass,
  SongIdea,
  SongVersion,
} from '@/types/tagline'

type StudioTab = 'new' | 'rescue' | 'songwriting' | 'session'

function createBlankNewIdea(): SongIdea {
  return {
    rawIdea: '',
    mode: 'generate',
    titleHint: '',
    referenceVibes: '',
    constraints: '',
    genre: null,
    genreId: null,
    moods: [],
    targetBpm: null,
  }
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
      creatorNotes: '',
      targetBpm: null,
      preserveStructureStrictly: true,
      tightenVerseLength: false,
      rewriteChorus: false,
    },
  }
}

function makeSessionId(): string {
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

export default function App() {
  const navigate = useNavigate()
  const pipeline = useMemo(() => new LyricPipeline(), [])
  const judge = useMemo(() => new LlmJudge(), [])
  const dnaService = useMemo(() => new InspirationDnaService(), [])

  const [activeTab, setActiveTab] = useState<StudioTab>('new')

  // Strictly isolated intake states: opening History into Session never clobbers New Song or Rescue.
  const [newIdea, setNewIdea] = useState<SongIdea>(createBlankNewIdea)
  const [rescueIdea, setRescueIdea] = useState<SongIdea>(createBlankRescueIdea)
  const [sessionIdea, setSessionIdea] = useState<SongIdea | null>(null)
  const [activeSession, setActiveSession] = useState<GenerationSession | null>(null)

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

  const cancelRef = useRef<PipelineCancellationToken | null>(null)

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
    } catch {
      // keep UI responsive even if storage quota is tight
    }
  }, [])

  async function runPipeline(params: {
    mode: 'generate' | 'rescue'
    idea: SongIdea
    resumeFromPassId?: string | null
    existingArtifacts?: Record<string, string>
  }): Promise<void> {
    if (running) return
    setErrorMsg(null)
    setRunning(true)
    setPipelineMode(params.mode)
    setActiveTab('session')

    const token = new PipelineCancellationToken()
    cancelRef.current = token
    const isResume = Boolean(params.resumeFromPassId)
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
        pinned: false,
        tags: params.mode === 'rescue' ? ['rescue'] : [],
      }

      setSessionIdea(params.idea)
      setActiveSession(session)
      setUndoStack([])
      setRedoStack([])
      await persistSession(session)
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
    setSessionIdea(session.idea)
    setActiveSession(session)
    setUndoStack([])
    setRedoStack([])
    setPasses([])
    setErrorMsg(null)
    setActiveTab('session')
    navigate('/')
  }

  function handleReusePrompt(idea: SongIdea): void {
    if (idea.mode === 'rescue' || idea.rescue) {
      setRescueIdea({ ...idea, mode: 'rescue' })
      setActiveTab('rescue')
    } else {
      setNewIdea({ ...idea, mode: 'generate' })
      setActiveTab('new')
    }
    navigate('/')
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
    void persistSession(updated)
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
    const next = applyVersionToResult(activeSession.result, version)
    updateActiveResult(next, { label: `Restored: ${version.label}`, source: 'revert' })
  }

  async function handleMakeMoreSpecific(): Promise<void> {
    if (!activeSession || busyAction) return
    setBusyAction('specific')
    setErrorMsg(null)
    try {
      const nextLyrics = await pipeline.makeMoreSpecific(activeSession.result.lyrics, {
        lockedLines: activeSession.result.lockedLines ?? [],
        feedbackContext: activeSession.result.sunoFeedback
          ? `SUNO FEEDBACK:\n${activeSession.result.sunoFeedback}`
          : undefined,
      })
      updateActiveResult(
        { ...activeSession.result, lyrics: nextLyrics },
        { label: 'Made more specific', source: 'refine' },
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Refinement failed.')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRegenerateSection(sectionTag: string): Promise<void> {
    if (!activeSession || busyAction) return
    setBusyAction('section')
    setErrorMsg(null)
    try {
      const nextLyrics = await pipeline.regenerateSection({
        lyrics: activeSession.result.lyrics,
        sectionTag,
        lockedLines: activeSession.result.lockedLines ?? [],
      })
      updateActiveResult(
        { ...activeSession.result, lyrics: nextLyrics },
        { label: `Regen ${sectionTag}`, source: 'section' },
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Section regeneration failed.')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRunAbTest(): Promise<void> {
    if (!activeSession || busyAction) return
    setBusyAction('ab')
    setErrorMsg(null)
    try {
      const ab = await pipeline.runAbExperiment({
        idea: sessionIdea ?? activeSession.idea,
        currentResult: activeSession.result,
      })
      updateActiveResult(ab.result, {
        label: `A/B Winner: Variant ${ab.winner}`,
        source: 'ab',
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'A/B test failed.')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRunJudge(): Promise<void> {
    if (!activeSession || busyAction) return
    setBusyAction('judge')
    setErrorMsg(null)
    try {
      const evalSummary = promptEval.evaluateResult(activeSession.result)
      const pct =
        evalSummary.maxScore === 0
          ? 0
          : Math.round((evalSummary.score / evalSummary.maxScore) * 100)
      const judged = await judge.judge({
        result: activeSession.result,
        localEvalLabel: `${pct}%`,
      })
      updateActiveResult({
        ...activeSession.result,
        llmJudge: {
          score: judged.score,
          maxScore: judged.maxScore,
          summary: judged.summary,
          strengths: judged.strengths,
          fixes: judged.fixes,
          ranAt: judged.ranAt,
        },
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'LLM Judge failed.')
    } finally {
      setBusyAction(null)
    }
  }

  async function handleSendChat(message: string): Promise<string> {
    if (!activeSession) return ''
    setBusyAction('chat')
    setErrorMsg(null)
    try {
      return await pipeline.sendChat({
        result: activeSession.result,
        message,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chat refinement failed.'
      setErrorMsg(msg)
      return msg
    } finally {
      setBusyAction(null)
    }
  }

  const studioShell = (
    <div className="min-h-dvh bg-ink text-text px-4 py-5 sm:px-6 pb-16">
      <div className="mx-auto max-w-3xl space-y-4">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/icons/tagline-icon-192.png"
              alt="Tagline"
              className="h-9 w-9 rounded-lg border border-line shrink-0"
            />
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-text leading-none">
                Tagline
              </h1>
              <p className="text-[11px] text-text-muted truncate mt-0.5">
                Suno pre-production &amp; lyric rescue
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link to="/history" className="studio-btn-outline text-xs py-1.5 px-2.5">
              <History className="h-4 w-4 text-mint" />
              <span className="hidden sm:inline">History</span>
            </Link>
            <Link to="/settings" className="studio-btn-outline text-xs py-1.5 px-2.5">
              <Settings className="h-4 w-4 text-amber" />
              <span className="hidden sm:inline">Settings</span>
            </Link>
          </div>
        </header>

        {/* Segmented switcher */}
        <nav
          aria-label="Workspace mode"
          className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-ink-elevated p-1"
        >
          {(
            [
              { id: 'new', label: 'New Song', icon: Sparkles },
              { id: 'rescue', label: 'Lyric Rescue', icon: Wand2 },
              { id: 'songwriting', label: 'Songwriting', icon: PenTool },
              { id: 'session', label: 'Session', icon: Music2 },
            ] as const
          ).map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col sm:flex-row items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] sm:text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber text-ink font-semibold'
                    : 'text-text-muted hover:text-text hover:bg-ink-soft'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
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
              running={running}
              onSubmit={() => void runPipeline({ mode: 'generate', idea: newIdea })}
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
              onSubmit={() => void runPipeline({ mode: 'rescue', idea: rescueIdea })}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'songwriting' && (
          <ErrorBoundary label="Songwriting Studio" resetKey="songwriting">
            <SongwritingScreen
              onRecordingChange={setIsRecording}
              metronomeToggleSignal={metronomeToggleSignal}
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
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  canUndo={undoStack.length > 0}
                  canRedo={redoStack.length > 0}
                  onSelectVersion={handleSelectVersion}
                  onMakeMoreSpecific={handleMakeMoreSpecific}
                  onRegenerateSection={handleRegenerateSection}
                  onRunAbTest={handleRunAbTest}
                  onRunJudge={handleRunJudge}
                  onSendChat={handleSendChat}
                  onRegeneratePrompt={(idea) => {
                    const mode = idea.mode === 'rescue' || idea.rescue ? 'rescue' : 'generate'
                    void runPipeline({ mode, idea })
                  }}
                  onEditAsNewIdea={handleReusePrompt}
                  busyAction={busyAction}
                />
              ) : (
                !running && (
                  <section className="rounded-xl border border-line bg-ink-elevated p-6 text-center space-y-3">
                    <h2 className="font-display text-xl font-semibold text-text">No Active Session</h2>
                    <p className="text-sm text-text-muted">
                      Generate a song, run Lyric Rescue, or open a saved session from History.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('new')}
                        className="studio-btn-primary text-xs"
                      >
                        New Song
                      </button>
                      <Link to="/history" className="studio-btn-outline text-xs">
                        Open History
                      </Link>
                    </div>
                  </section>
                )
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
      <PwaUpdateHost suppressed={running || isRecording} />
    </ErrorBoundary>
  )
}
