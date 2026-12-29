import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Mic,
  Minus,
  Pause,
  Play,
  Plus,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
import {
  FieldWandSheet,
  WandButton,
  type FieldWandRequest,
} from '@/components/FieldWandSheet'
import { GlossaryButton, GlossarySheet } from '@/components/GlossarySheet'
import {
  ReviewChangesSheet,
  type PendingSongChange,
} from '@/components/ReviewChangesSheet'
import { appendStyleTerm } from '@/data/musicGlossary'
import { ClicheDetector } from '@/services/clicheDetector'
import {
  createBlankDraft,
  deleteDraftWithMemos,
  listDrafts,
  saveDraft,
} from '@/services/draftService'
import {
  DEFAULT_BPM,
  MAX_BPM,
  MIN_BPM,
  MetronomeEngine,
  calculateTapTempoBpm,
  clampBpm,
} from '@/services/metronome'
import { RhymeHelper, type RhymeSuggestions } from '@/services/rhymeHelper'
import {
  SUNO_QUICK_TAGS,
  extractWordAtSelection,
  insertStructureTag,
  replaceWordRange,
  type WordRange,
} from '@/services/songwritingHelpers'
import { SyllableAnalyzer } from '@/services/syllableAnalyzer'
import {
  deleteVoiceMemo,
  formatDurationMs,
  isVoiceRecordingSupported,
  listVoiceMemosForDraft,
  saveVoiceMemo,
  selectSupportedAudioMimeType,
} from '@/services/voiceMemoService'
import {
  loadActiveDraftId,
  saveActiveDraftId,
} from '@/services/workspaceState'
import type { SongwritingDraft, VoiceMemoRecord } from '@/types/tagline'

export interface SongwritingScreenProps {
  onRecordingChange?: (recording: boolean) => void
  metronomeToggleSignal?: number
  onProposeChange?: (change: PendingSongChange) => void
  onSendToRescue?: (payload: {
    title: string
    lyrics: string
    targetGenreMood?: string
    bpm: number | null
  }) => void
  onOpenInSession?: (payload: {
    title: string
    lyrics: string
    targetGenreMood?: string
    bpm: number | null
  }) => void
}

type StudioSheet = 'drafts' | 'boneyard' | 'memos' | 'rhymes' | 'flow' | null
type TimeSignature = '4/4' | '3/4' | '6/8'

function beatsForSignature(sig: TimeSignature): number {
  if (sig === '3/4') return 3
  if (sig === '6/8') return 6
  return 4
}

export function SongwritingScreen({
  onRecordingChange,
  metronomeToggleSignal = 0,
  onProposeChange,
  onSendToRescue,
  onOpenInSession,
}: SongwritingScreenProps) {
  const [drafts, setDrafts] = useState<SongwritingDraft[]>([])
  const [activeDraft, setActiveDraft] = useState<SongwritingDraft | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [loading, setLoading] = useState(true)
  const [wandRequest, setWandRequest] = useState<FieldWandRequest | null>(null)
  const [localPendingChange, setLocalPendingChange] = useState<PendingSongChange | null>(null)
  const [glossaryOpen, setGlossaryOpen] = useState(false)

  const handlePropose = (change: PendingSongChange) => {
    if (onProposeChange) {
      onProposeChange(change)
      return
    }
    setLocalPendingChange(change)
  }

  // Modal sheets
  const [openSheet, setOpenSheet] = useState<StudioSheet>(null)
  const [confirmDeleteDraftId, setConfirmDeleteDraftId] = useState<string | null>(null)
  const [flowNotice, setFlowNotice] = useState<string | null>(null)

  // Rhyme lookup
  const [rhymeQuery, setRhymeQuery] = useState('')
  const [activeWordRange, setActiveWordRange] = useState<WordRange | null>(null)
  const [rhymeSuggestions, setRhymeSuggestions] = useState<RhymeSuggestions>({
    query: '',
    perfectRhymes: [],
    slantRhymes: [],
    synonymsBySyllables: {},
    isEmpty: true,
  })
  const [rhymeLoading, setRhymeLoading] = useState(false)
  const [copiedWord, setCopiedWord] = useState<string | null>(null)
  const rhymeAbortRef = useRef<AbortController | null>(null)

  // Structure tag strip scroll ref
  const tagStripRef = useRef<HTMLDivElement | null>(null)

  // Metronome
  const engineRef = useRef<MetronomeEngine | null>(null)
  const [metroRunning, setMetroRunning] = useState(false)
  const [currentBeat, setCurrentBeat] = useState(0)
  const tapTimesRef = useRef<number[]>([])

  // Voice memos
  const [memos, setMemos] = useState<VoiceMemoRecord[]>([])
  const [memoUrls, setMemoUrls] = useState<Record<string, string>>({})
  const memoUrlsRef = useRef<Record<string, string>>({})
  const [recording, setRecording] = useState(false)
  const [recordError, setRecordError] = useState<string | null>(null)
  const [recordElapsedMs, setRecordElapsedMs] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recordChunksRef = useRef<Blob[]>([])
  const recordStartRef = useRef<number>(0)
  const recordTimerRef = useRef<number | null>(null)

  const lyricsRef = useRef<HTMLTextAreaElement | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const pendingDraftRef = useRef<SongwritingDraft | null>(null)
  const lastToggleSignalRef = useRef(metronomeToggleSignal)

  const revokeAllMemoUrls = useCallback(() => {
    for (const url of Object.values(memoUrlsRef.current)) {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url)
      }
    }
    memoUrlsRef.current = {}
    setMemoUrls({})
  }, [])

  const loadMemos = useCallback(
    async (draftId: string) => {
      const rows = await listVoiceMemosForDraft(draftId)
      revokeAllMemoUrls()
      const nextUrls: Record<string, string> = {}
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        for (const memo of rows) {
          if (memo.blob instanceof Blob) {
            nextUrls[memo.id] = URL.createObjectURL(memo.blob)
          }
        }
      }
      memoUrlsRef.current = nextUrls
      setMemoUrls(nextUrls)
      setMemos(rows)
    },
    [revokeAllMemoUrls],
  )

  useEffect(() => {
    let active = true
    void (async () => {
      const existing = await listDrafts()
      if (!active) return
      if (existing.length > 0) {
        setDrafts(existing)
        const savedDraftId = loadActiveDraftId()
        const initialDraft =
          (savedDraftId ? existing.find((d) => d.id === savedDraftId) : undefined) ??
          existing[0]
        setActiveDraft(initialDraft)
        saveActiveDraftId(initialDraft.id)
        await loadMemos(initialDraft.id)
      } else {
        const fresh = await saveDraft(createBlankDraft())
        if (!active) return
        setDrafts([fresh])
        setActiveDraft(fresh)
        saveActiveDraftId(fresh.id)
        setMemos([])
      }
      setLoading(false)
    })()

    const engine = new MetronomeEngine({
      onBeat: (beat) => setCurrentBeat(beat),
    })
    engineRef.current = engine

    return () => {
      active = false
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      if (pendingDraftRef.current) {
        const draftToFlush = pendingDraftRef.current
        pendingDraftRef.current = null
        void saveDraft(draftToFlush)
      }
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current)
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop()
      }
      streamRef.current?.getTracks().forEach((t) => t.stop())
      void engine.dispose()
      revokeAllMemoUrls()
      onRecordingChange?.(false)
    }
  }, [loadMemos, onRecordingChange, revokeAllMemoUrls])

  const scheduleAutoSave = useCallback((draft: SongwritingDraft) => {
    setSaveState('saving')
    pendingDraftRef.current = draft
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
    }
    saveTimerRef.current = window.setTimeout(() => {
      const toSave = pendingDraftRef.current
      pendingDraftRef.current = null
      saveTimerRef.current = null
      if (!toSave) return
      void (async () => {
        const saved = await saveDraft(toSave)
        setDrafts((prev) => {
          const rest = prev.filter((d) => d.id !== saved.id)
          return [saved, ...rest]
        })
        setSaveState('saved')
      })()
    }, 350)
  }, [])

  useEffect(() => {
    const flushDraft = () => {
      if (!pendingDraftRef.current) return
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      const toSave = pendingDraftRef.current
      pendingDraftRef.current = null
      void saveDraft(toSave)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraft()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', flushDraft)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', flushDraft)
    }
  }, [])

  const updateActiveDraft = useCallback(
    (patch: Partial<SongwritingDraft>) => {
      setActiveDraft((prev) => {
        if (!prev) return prev
        const next: SongwritingDraft = {
          ...prev,
          ...patch,
          updatedAt: new Date().toISOString(),
        }
        scheduleAutoSave(next)
        return next
      })
    },
    [scheduleAutoSave],
  )

  const activeTimeSig: TimeSignature =
    activeDraft?.timeSignature === '3/4' || activeDraft?.timeSignature === '6/8'
      ? activeDraft.timeSignature
      : '4/4'

  const handleToggleMetronome = useCallback(async () => {
    const engine = engineRef.current
    if (!engine) return
    if (engine.isRunning) {
      engine.stop()
      setMetroRunning(false)
      return
    }
    engine.setBpm(clampBpm(activeDraft?.bpm ?? DEFAULT_BPM))
    engine.setBeatsPerBar(beatsForSignature(activeTimeSig))
    const ok = await engine.start()
    setMetroRunning(ok)
  }, [activeDraft?.bpm, activeTimeSig])

  useEffect(() => {
    if (metronomeToggleSignal !== lastToggleSignalRef.current) {
      lastToggleSignalRef.current = metronomeToggleSignal
      void handleToggleMetronome()
    }
  }, [handleToggleMetronome, metronomeToggleSignal])

  const handleBpmChange = (raw: number) => {
    const nextBpm = clampBpm(raw)
    engineRef.current?.setBpm(nextBpm)
    updateActiveDraft({ bpm: nextBpm })
  }

  const handleTimeSignatureChange = (sig: TimeSignature) => {
    engineRef.current?.setBeatsPerBar(beatsForSignature(sig))
    setCurrentBeat(0)
    updateActiveDraft({ timeSignature: sig })
  }

  const handleTapTempo = () => {
    const now = Date.now()
    const recent = tapTimesRef.current.filter((t) => now - t < 2500)
    recent.push(now)
    tapTimesRef.current = recent
    const bpm = calculateTapTempoBpm(recent)
    if (bpm !== null) {
      handleBpmChange(bpm)
    }
  }

  const handleCreateDraft = async () => {
    const fresh = await saveDraft(createBlankDraft())
    setDrafts((prev) => [fresh, ...prev])
    setActiveDraft(fresh)
    saveActiveDraftId(fresh.id)
    setSaveState('saved')
    await loadMemos(fresh.id)
    setOpenSheet(null)
  }

  const handleSelectDraft = async (draftId: string) => {
    const target = drafts.find((d) => d.id === draftId)
    if (!target) return
    setActiveDraft(target)
    saveActiveDraftId(target.id)
    engineRef.current?.setBpm(clampBpm(target.bpm ?? DEFAULT_BPM))
    const sig: TimeSignature =
      target.timeSignature === '3/4' || target.timeSignature === '6/8'
        ? target.timeSignature
        : '4/4'
    engineRef.current?.setBeatsPerBar(beatsForSignature(sig))
    await loadMemos(target.id)
    setOpenSheet(null)
  }

  const handleDeleteDraft = async (draftId?: string) => {
    const targetId = draftId ?? activeDraft?.id
    if (!targetId) return
    setConfirmDeleteDraftId(null)
    await deleteDraftWithMemos(targetId)
    const remaining = drafts.filter((d) => d.id !== targetId)
    if (targetId === activeDraft?.id) {
      revokeAllMemoUrls()
      if (remaining.length > 0) {
        setDrafts(remaining)
        setActiveDraft(remaining[0])
        saveActiveDraftId(remaining[0].id)
        await loadMemos(remaining[0].id)
      } else {
        const fresh = await saveDraft(createBlankDraft())
        setDrafts([fresh])
        setActiveDraft(fresh)
        saveActiveDraftId(fresh.id)
        setMemos([])
      }
    } else {
      setDrafts(remaining)
    }
  }

  const handleInsertTag = (tag: string) => {
    if (!activeDraft) return
    const el = lyricsRef.current
    const start = el?.selectionStart ?? activeDraft.lyrics.length
    const end = el?.selectionEnd ?? activeDraft.lyrics.length
    const next = insertStructureTag(
      { text: activeDraft.lyrics, selectionStart: start, selectionEnd: end },
      tag,
    )
    updateActiveDraft({ lyrics: next.text })
    requestAnimationFrame(() => {
      if (lyricsRef.current) {
        lyricsRef.current.focus()
        lyricsRef.current.setSelectionRange(next.selectionStart, next.selectionEnd)
      }
    })
  }

  const runRhymeLookup = useCallback(async (rawQuery: string) => {
    const normalized = RhymeHelper.normalizeQuery(rawQuery)
    rhymeAbortRef.current?.abort()
    if (!normalized) {
      setRhymeSuggestions({
        query: '',
        perfectRhymes: [],
        slantRhymes: [],
        synonymsBySyllables: {},
        isEmpty: true,
      })
      setRhymeLoading(false)
      return
    }

    const controller = new AbortController()
    rhymeAbortRef.current = controller
    setRhymeLoading(true)
    try {
      const result = await RhymeHelper.lookup(normalized, controller.signal)
      if (!controller.signal.aborted) {
        setRhymeSuggestions(result)
        setRhymeLoading(false)
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (!controller.signal.aborted) {
        setRhymeLoading(false)
      }
    }
  }, [])

  const handleOpenRhymeAtCursor = () => {
    if (activeDraft && lyricsRef.current) {
      const el = lyricsRef.current
      const found = extractWordAtSelection(activeDraft.lyrics, el.selectionStart, el.selectionEnd)
      if (found) {
        setActiveWordRange(found)
        setRhymeQuery(found.word)
        setOpenSheet('rhymes')
        void runRhymeLookup(found.word)
        return
      }
      setActiveWordRange(null)
    }
    setOpenSheet('rhymes')
  }

  const handleCopyRhymeWord = (word: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(word)
    }
    setCopiedWord(word)
    window.setTimeout(() => {
      setCopiedWord((prev) => (prev === word ? null : prev))
    }, 1200)
  }

  const handleReplaceRhymeWord = (word: string) => {
    if (!activeDraft || !activeWordRange) return
    const next = replaceWordRange(
      {
        text: activeDraft.lyrics,
        selectionStart: activeWordRange.start,
        selectionEnd: activeWordRange.end,
      },
      activeWordRange.start,
      activeWordRange.end,
      word,
    )
    updateActiveDraft({ lyrics: next.text })
    setActiveWordRange({
      word,
      start: activeWordRange.start,
      end: activeWordRange.start + word.length,
    })
    setRhymeQuery(word)
  }

  const handleScrollTagStrip = (delta: number) => {
    tagStripRef.current?.scrollBy({ left: delta, behavior: 'smooth' })
  }

  const stopRecording = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current)
      recordTimerRef.current = null
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setRecording(false)
    onRecordingChange?.(false)
  }, [onRecordingChange])

  const startRecording = async () => {
    if (!activeDraft || recording) return
    setRecordError(null)
    if (!isVoiceRecordingSupported()) {
      setRecordError('Voice recording is not supported in this browser.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mimeType = selectSupportedAudioMimeType()
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream)
      recorderRef.current = recorder
      recordChunksRef.current = []
      recordStartRef.current = Date.now()
      setRecordElapsedMs(0)

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordChunksRef.current.push(event.data)
        }
      }

      recorder.onstop = () => {
        const durationMs = Math.max(250, Date.now() - recordStartRef.current)
        const finalMime = recorder.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(recordChunksRef.current, { type: finalMime })
        recordChunksRef.current = []
        if (blob.size === 0) return

        const memo: VoiceMemoRecord = {
          id: `memo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          draftId: activeDraft.id,
          title: `Take ${memos.length + 1}`,
          mimeType: finalMime,
          durationMs,
          blob,
          createdAt: new Date().toISOString(),
        }
        void (async () => {
          await saveVoiceMemo(memo)
          await loadMemos(activeDraft.id)
        })()
      }

      recorder.start()
      setRecording(true)
      onRecordingChange?.(true)
      recordTimerRef.current = window.setInterval(() => {
        setRecordElapsedMs(Date.now() - recordStartRef.current)
      }, 250)
    } catch (err) {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      setRecording(false)
      onRecordingChange?.(false)
      setRecordError(
        err instanceof Error
          ? `Microphone unavailable: ${err.message}`
          : 'Microphone permission was denied.',
      )
    }
  }

  const handleDeleteMemo = async (memoId: string) => {
    const existingUrl = memoUrlsRef.current[memoId]
    if (existingUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(existingUrl)
    }
    const nextUrls = { ...memoUrlsRef.current }
    delete nextUrls[memoId]
    memoUrlsRef.current = nextUrls
    setMemoUrls(nextUrls)
    setMemos((prev) => prev.filter((m) => m.id !== memoId))
    await deleteVoiceMemo(memoId)
  }

  // Live lightweight flow check status
  const liveFlow = useMemo(() => {
    const lyrics = activeDraft?.lyrics ?? ''
    if (!SyllableAnalyzer.hasAnalyzableLyrics(lyrics)) {
      return {
        outlierCount: 0,
        clicheCount: 0,
        hasContent: false,
        combined: null,
        lineInfo: new Map(),
        lines: [] as string[],
      }
    }
    const sylFeedback = SyllableAnalyzer.analyze(lyrics)
    const combined = ClicheDetector.combineWithSyllables(lyrics, sylFeedback)
    const lineInfo = SyllableAnalyzer.analyzeLines(lyrics)
    let outlierCount = 0
    for (const info of lineInfo.values()) {
      if (info.isOutlier) outlierCount += 1
    }
    return {
      outlierCount,
      clicheCount: combined.clicheHits.length,
      hasContent: true,
      combined,
      lineInfo,
      lines: lyrics.split('\n'),
    }
  }, [activeDraft?.lyrics])

  useEffect(() => {
    if (liveFlow.hasContent && flowNotice) {
      setFlowNotice(null)
    }
  }, [flowNotice, liveFlow.hasContent])

  useEffect(() => {
    return () => {
      rhymeAbortRef.current?.abort()
    }
  }, [])

  const boneyardCount = useMemo(() => {
    return (activeDraft?.boneyard ?? '')
      .split('\n')
      .filter((line) => line.trim().length > 0).length
  }, [activeDraft?.boneyard])

  if (loading || !activeDraft) {
    return (
      <div className="py-8 text-center text-sm text-text-muted">
        Loading songwriting studio…
      </div>
    )
  }

  const bpm = clampBpm(activeDraft.bpm ?? DEFAULT_BPM)
  const displayDraftTitle = activeDraft.title.trim() || 'Untitled draft'

  return (
    <div className="space-y-3.5">
      {/* Compact 2-row pill toolbar at the very top */}
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setOpenSheet('drafts')}
            className="flex items-center justify-between gap-2 rounded-full border border-line bg-ink-elevated px-3.5 py-2 text-xs font-medium text-text hover:border-amber transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <FileText className="h-3.5 w-3.5 text-amber shrink-0" />
              <span className="truncate">{displayDraftTitle}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-text-muted shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setOpenSheet('boneyard')}
            className="flex items-center justify-center gap-1.5 rounded-full border border-line bg-ink-elevated px-3.5 py-2 text-xs font-medium text-text hover:border-amber transition-colors cursor-pointer"
          >
            <Archive className="h-3.5 w-3.5 text-text-muted shrink-0" />
            <span>Boneyard{boneyardCount > 0 ? ` (${boneyardCount})` : ''}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setOpenSheet('memos')}
            className="flex items-center justify-center gap-1.5 rounded-full border border-line bg-ink-elevated px-3.5 py-2 text-xs font-medium text-text hover:border-amber transition-colors cursor-pointer"
          >
            <Mic className={`h-3.5 w-3.5 shrink-0 ${recording ? 'text-danger' : 'text-mint'}`} />
            <span>Memos{memos.length > 0 ? ` (${memos.length})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenRhymeAtCursor}
            className="flex items-center justify-center gap-1.5 rounded-full border border-line bg-ink-elevated px-3.5 py-2 text-xs font-medium text-text hover:border-mint transition-colors cursor-pointer"
          >
            <BookOpen className="h-3.5 w-3.5 text-amber shrink-0" />
            <span>Rhymes</span>
          </button>
        </div>
      </div>

      {/* Sleek compact Metronome card */}
      <section className="rounded-xl border border-line bg-ink-elevated p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={metroRunning ? 'Stop metronome' : 'Start metronome'}
              onClick={() => void handleToggleMetronome()}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer ${
                metroRunning
                  ? 'bg-danger text-ink'
                  : 'bg-amber text-ink'
              }`}
            >
              {metroRunning ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
              )}
            </button>

            <div className="flex items-center gap-1" aria-hidden="true">
              {[0, 1, 2, 3].map((beat) => (
                <span
                  key={beat}
                  className={`h-2 w-2 rounded-full transition-colors ${
                    metroRunning && currentBeat % 4 === beat
                      ? beat === 0
                        ? 'bg-amber'
                        : 'bg-mint'
                      : 'bg-line'
                  }`}
                />
              ))}
            </div>

            <span className="font-mono text-sm font-semibold text-text tabular-nums ml-1">
              {bpm} BPM
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Decrease BPM"
                onClick={() => handleBpmChange(bpm - 1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-line bg-ink-soft text-text hover:border-amber cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Increase BPM"
                onClick={() => handleBpmChange(bpm + 1)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-line bg-ink-soft text-text hover:border-amber cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleTapTempo}
              className="rounded-full bg-amber px-3 py-1 text-xs font-semibold text-ink hover:brightness-105 cursor-pointer shrink-0"
            >
              Tap
            </button>
            <select
              aria-label="Time signature"
              value={activeTimeSig}
              onChange={(e) => handleTimeSignatureChange(e.target.value as TimeSignature)}
              className="rounded-full border border-line bg-ink-soft px-2 py-1 text-xs font-mono text-text focus:outline-none focus:border-amber cursor-pointer shrink-0"
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="6/8">6/8</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-medium text-text-muted shrink-0">Tempo</span>
          <input
            type="range"
            aria-label="Tempo BPM"
            min={MIN_BPM}
            max={MAX_BPM}
            value={bpm}
            onChange={(e) => handleBpmChange(Number(e.target.value))}
            className="flex-1 accent-amber"
          />
          <span className="text-[10px] font-mono text-text-muted shrink-0 w-10 text-right">
            {saveState === 'saving' ? 'Saving' : saveState === 'saved' ? 'Saved' : ''}
          </span>
        </div>
      </section>

      {/* Working title & Target genre / mood */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="write-title" className="block text-[11px] font-medium text-text-muted">
              Working title
            </label>
            <WandButton
              label="Working title"
              onClick={() =>
                setWandRequest({
                  field: 'title',
                  label: 'Working title',
                  currentValue: activeDraft.title,
                  context: {
                    lyrics: activeDraft.lyrics,
                    stylePrompt: activeDraft.targetGenreMood,
                    targetBpm: bpm,
                  },
                  onApplyValue: (nextVal) => updateActiveDraft({ title: nextVal }),
                })
              }
            />
          </div>
          <input
            id="write-title"
            type="text"
            aria-label="Working title"
            value={activeDraft.title}
            onChange={(e) => updateActiveDraft({ title: e.target.value })}
            placeholder="Untitled draft"
            className="studio-input font-display text-sm font-semibold py-2"
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="write-genre-mood" className="block text-[11px] font-medium text-text-muted">
              Target genre / mood
            </label>
            <div className="flex items-center gap-1.5">
              <GlossaryButton
                label="Musical Terms Glossary for Target genre / mood"
                onClick={() => setGlossaryOpen(true)}
              />
              <WandButton
                label="Target genre / mood"
                onClick={() =>
                  setWandRequest({
                    field: 'style',
                    label: 'Target genre / mood',
                    currentValue: activeDraft.targetGenreMood ?? '',
                    context: {
                      title: activeDraft.title,
                      lyrics: activeDraft.lyrics,
                      targetBpm: bpm,
                    },
                    onApplyValue: (nextVal) => updateActiveDraft({ targetGenreMood: nextVal }),
                  })
                }
              />
            </div>
          </div>
          <input
            id="write-genre-mood"
            type="text"
            aria-label="Target genre / mood"
            value={activeDraft.targetGenreMood ?? ''}
            onChange={(e) => updateActiveDraft({ targetGenreMood: e.target.value })}
            placeholder="e.g., indie rock, late-night bittersweet"
            className="studio-input text-xs py-2"
          />
        </div>
      </div>

      {/* Single horizontally scrollable row of amber-outlined Suno structure tags */}
      <div className="relative flex items-center gap-1">
        <button
          type="button"
          aria-label="Scroll tags left"
          onClick={() => handleScrollTagStrip(-180)}
          className="hidden sm:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text hover:border-amber cursor-pointer"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>

        <div className="relative flex-1 min-w-0">
          <div
            ref={tagStripRef}
            className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5 pr-8"
          >
            {SUNO_QUICK_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => handleInsertTag(tag)}
                className="shrink-0 whitespace-nowrap rounded-full border border-amber/55 bg-ink-elevated px-3 py-1 text-xs font-mono text-amber hover:bg-amber/15 transition-colors cursor-pointer"
              >
                {tag}
              </button>
            ))}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-ink to-transparent"
          />
        </div>

        <button
          type="button"
          aria-label="Scroll tags right"
          onClick={() => handleScrollTagStrip(180)}
          className="hidden sm:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text hover:border-amber cursor-pointer"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Slim inline Flow check status bar directly above lyrics editor */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-ink-elevated px-3 py-1.5">
          <div className="flex items-center gap-1.5 min-w-0 text-xs">
            {!liveFlow.hasContent ? (
              <span className="text-text-muted truncate">Start writing to check syllable flow</span>
            ) : liveFlow.outlierCount === 0 && liveFlow.clicheCount === 0 ? (
              <>
                <Check className="h-3.5 w-3.5 text-mint shrink-0" />
                <span className="text-mint truncate">
                  Syllable flow looks even across sections
                </span>
              </>
            ) : (
              <>
                <Activity className="h-3.5 w-3.5 text-amber shrink-0" />
                <span className="text-amber truncate">
                  {[
                    liveFlow.outlierCount > 0
                      ? `${liveFlow.outlierCount} outlier line${liveFlow.outlierCount === 1 ? '' : 's'}`
                      : '',
                    liveFlow.clicheCount > 0
                      ? `${liveFlow.clicheCount} cliché hit${liveFlow.clicheCount === 1 ? '' : 's'}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!liveFlow.hasContent) {
                setFlowNotice('No lyric lines to analyze yet — write a line under a section tag first.')
                return
              }
              setFlowNotice(null)
              setOpenSheet('flow')
            }}
            className="shrink-0 rounded-full border border-line bg-ink-soft px-2.5 py-1 text-[11px] font-medium text-text hover:border-amber transition-colors cursor-pointer"
          >
            Flow check
          </button>
        </div>
        {flowNotice && (
          <p role="status" className="px-1 text-[11px] text-amber">
            {flowNotice}
          </p>
        )}
      </div>

      {/* Lyrics editor */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="write-lyrics" className="text-[11px] font-medium text-text-muted">
            Lyrics
          </label>
          <WandButton
            label="Draft lyrics"
            onClick={() =>
              setWandRequest({
                field: 'lyrics',
                label: 'Draft lyrics',
                currentValue: activeDraft.lyrics,
                context: {
                  title: activeDraft.title,
                  stylePrompt: activeDraft.targetGenreMood,
                  targetBpm: bpm,
                },
                onApplyValue: (nextVal) => updateActiveDraft({ lyrics: nextVal }),
              })
            }
          />
        </div>
        <textarea
          id="write-lyrics"
          ref={lyricsRef}
          aria-label="Draft lyrics"
          rows={10}
          value={activeDraft.lyrics}
          onChange={(e) => updateActiveDraft({ lyrics: e.target.value })}
          placeholder="[Verse 1]&#10;Write your verses, hooks, and ad-libs here…"
          className="studio-input font-mono text-xs leading-relaxed"
        />
      </div>

      {/* Send to Tagline Pipeline card */}
      <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2.5">
        <div>
          <h3 className="text-sm font-semibold text-text">
            Send to Tagline Pipeline ({bpm} BPM carried over)
          </h3>
          <p className="text-xs text-text-muted mt-0.5">
            Pre-fills Lyric Rescue with this draft&apos;s lyrics, title, target genre/mood, and
            metronome BPM.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!onSendToRescue || !activeDraft.lyrics.trim()}
            onClick={() =>
              onSendToRescue?.({
                title: activeDraft.title,
                lyrics: activeDraft.lyrics,
                targetGenreMood: activeDraft.targetGenreMood,
                bpm,
              })
            }
            className="studio-btn-primary w-full text-xs py-2.5"
          >
            <Wand2 className="h-3.5 w-3.5" />
            Send to Lyric Rescue
          </button>
          <button
            type="button"
            disabled={!onOpenInSession || !activeDraft.lyrics.trim()}
            onClick={() =>
              onOpenInSession?.({
                title: activeDraft.title,
                lyrics: activeDraft.lyrics,
                targetGenreMood: activeDraft.targetGenreMood,
                bpm,
              })
            }
            className="studio-btn-outline w-full text-xs py-2.5"
          >
            Open in Session
          </button>
        </div>
      </section>

      {/* Draft Switcher Sheet */}
      {openSheet === 'drafts' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Drafts"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setConfirmDeleteDraftId(null)
              setOpenSheet(null)
            }
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated p-4 max-h-[80dvh] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-text">Drafts</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCreateDraft()}
                  className="studio-btn-primary text-xs py-1.5 px-3"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New draft
                </button>
                <button
                  type="button"
                  aria-label="Close drafts"
                  onClick={() => {
                    setConfirmDeleteDraftId(null)
                    setOpenSheet(null)
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-text-muted hover:text-text cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <ul className="space-y-1.5 overflow-y-auto">
              {drafts.map((d) => {
                const isCurrent = d.id === activeDraft.id
                const isConfirming = confirmDeleteDraftId === d.id
                return (
                  <li
                    key={d.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                      isCurrent
                        ? 'border-mint/50 bg-mint/10'
                        : 'border-line bg-ink-soft'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteDraftId(null)
                        void handleSelectDraft(d.id)
                      }}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-sm font-medium text-text truncate">
                        {d.title || 'Untitled draft'}
                      </div>
                      <div className="text-[11px] text-text-muted">
                        {d.bpm ? `${d.bpm} BPM · ` : ''}
                        {new Date(d.updatedAt).toLocaleDateString()}
                      </div>
                    </button>
                    {isConfirming ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleDeleteDraft(d.id)}
                          className="rounded-md bg-danger px-2 py-1 text-[11px] font-semibold text-ink hover:opacity-90 cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDraftId(null)}
                          className="rounded-md border border-line bg-ink-elevated px-2 py-1 text-[11px] text-text-muted hover:text-text cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${d.title || 'Untitled draft'}`}
                        onClick={() => setConfirmDeleteDraftId(d.id)}
                        className="p-1.5 text-text-muted hover:text-danger cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Boneyard Modal/Sheet */}
      {openSheet === 'boneyard' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Boneyard"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheet(null)
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold text-text">Boneyard</h2>
                <p className="text-xs text-text-muted">
                  Spare lines and cut hooks saved with this draft.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Boneyard"
                onClick={() => setOpenSheet(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-text-muted hover:text-text cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <AutoGrowTextarea
              aria-label="Boneyard scratchpad"
              minRows={5}
              value={activeDraft.boneyard ?? ''}
              onChange={(e) => updateActiveDraft({ boneyard: e.target.value })}
              placeholder="Drop spare lines here…"
              className="text-xs font-mono"
            />
          </div>
        </div>
      )}

      {/* Voice Memos Modal/Sheet */}
      {openSheet === 'memos' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Voice Memos"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheet(null)
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated p-4 max-h-[80dvh] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold text-text">Voice Memos</h2>
                <p className="text-xs text-text-muted">Saved locally with this draft.</p>
              </div>
              <button
                type="button"
                aria-label="Close Voice Memos"
                onClick={() => setOpenSheet(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-text-muted hover:text-text cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="studio-btn-outline border-danger text-danger text-xs w-full"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop recording ({formatDurationMs(recordElapsedMs)})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startRecording()}
                className="studio-btn-primary text-xs w-full"
              >
                <Mic className="h-3.5 w-3.5" />
                Record Memo
              </button>
            )}

            {recordError && (
              <div
                role="alert"
                className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                {recordError}
              </div>
            )}

            <div className="overflow-y-auto space-y-2">
              {memos.length === 0 ? (
                <p className="text-xs text-text-muted text-center py-3">
                  No voice memos recorded for this draft yet.
                </p>
              ) : (
                memos.map((memo) => (
                  <div
                    key={memo.id}
                    className="rounded-lg border border-line bg-ink-soft p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-text">{memo.title}</p>
                        <p className="text-[10px] text-text-muted">
                          {formatDurationMs(memo.durationMs)} · {memo.mimeType}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMemo(memo.id)}
                        aria-label={`Delete ${memo.title}`}
                        className="p-1.5 text-danger hover:opacity-80 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {memoUrls[memo.id] && (
                      <audio controls src={memoUrls[memo.id]} className="w-full h-9" />
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rhyme Helper Modal/Sheet */}
      {openSheet === 'rhymes' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Rhyme Helper"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheet(null)
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated p-4 max-h-[80dvh] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold text-text">Rhyme Helper</h2>
                <p className="text-[11px] text-text-muted">
                  {activeWordRange ? `Replacing “${activeWordRange.word}”` : 'Tap a word to copy'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Rhyme Helper"
                onClick={() => setOpenSheet(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-text-muted hover:text-text cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void runRhymeLookup(rhymeQuery)
              }}
            >
              <input
                type="text"
                aria-label="Rhyme lookup word"
                value={rhymeQuery}
                onChange={(e) => {
                  setRhymeQuery(e.target.value)
                  setActiveWordRange(null)
                }}
                placeholder="Type a word (e.g., night, fire, rain)…"
                className="studio-input text-xs flex-1"
              />
              <button
                type="submit"
                disabled={rhymeLoading || !RhymeHelper.normalizeQuery(rhymeQuery)}
                className="studio-btn-primary text-xs py-2 px-3.5 shrink-0"
              >
                {rhymeLoading ? 'Finding…' : 'Find'}
              </button>
            </form>

            <div className="overflow-y-auto space-y-3">
              {!rhymeSuggestions.query && !rhymeLoading ? (
                <p className="text-xs text-text-muted">
                  Type a full word and press Enter or tap Find — or place your cursor on a lyric word and tap Rhymes.
                </p>
              ) : rhymeLoading ? (
                <p className="text-xs text-text-muted">Looking up rhymes…</p>
              ) : (
                <>
                  {rhymeSuggestions.source && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
                      <span>Results for “{rhymeSuggestions.query}”</span>
                      <span className="rounded-full border border-line bg-ink-soft px-2 py-0.5 text-[10px] font-mono">
                        {rhymeSuggestions.source === 'ai' ? 'AI' : 'Datamuse'}
                      </span>
                    </div>
                  )}

                  {rhymeSuggestions.error && (
                    <div
                      role="alert"
                      className="rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-xs text-amber"
                    >
                      {rhymeSuggestions.error}
                    </div>
                  )}

                  {!rhymeSuggestions.error && rhymeSuggestions.isEmpty && (
                    <p className="text-xs text-text-muted">
                      No rhymes found for “{rhymeSuggestions.query}”.
                    </p>
                  )}

                  {rhymeSuggestions.perfectRhymes.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold text-mint mb-1.5">Perfect Rhymes</p>
                      <div className="flex flex-wrap gap-1.5">
                        {rhymeSuggestions.perfectRhymes.map((w) => (
                          <div
                            key={w}
                            className="inline-flex items-center gap-1 rounded-md border border-mint/30 bg-mint/10 px-2 py-1 text-xs text-mint"
                          >
                            <span>{w}</span>
                            {activeWordRange && (
                              <button
                                type="button"
                                onClick={() => handleReplaceRhymeWord(w)}
                                aria-label={`Replace word with ${w}`}
                                className="rounded px-1 py-0.5 text-[10px] font-semibold bg-mint text-ink hover:brightness-105 cursor-pointer"
                              >
                                Replace word
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyRhymeWord(w)}
                              aria-label={`Copy ${w}`}
                              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] border border-mint/40 hover:bg-mint/20 cursor-pointer"
                            >
                              {copiedWord === w ? (
                                <Check className="h-2.5 w-2.5" />
                              ) : (
                                <Copy className="h-2.5 w-2.5" />
                              )}
                              <span>{copiedWord === w ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {rhymeSuggestions.slantRhymes.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold text-amber mb-1.5">Slant Rhymes</p>
                      <div className="flex flex-wrap gap-1.5">
                        {rhymeSuggestions.slantRhymes.map((w) => (
                          <div
                            key={w}
                            className="inline-flex items-center gap-1 rounded-md border border-amber/30 bg-amber/10 px-2 py-1 text-xs text-amber"
                          >
                            <span>{w}</span>
                            {activeWordRange && (
                              <button
                                type="button"
                                onClick={() => handleReplaceRhymeWord(w)}
                                aria-label={`Replace word with ${w}`}
                                className="rounded px-1 py-0.5 text-[10px] font-semibold bg-amber text-ink hover:brightness-105 cursor-pointer"
                              >
                                Replace word
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyRhymeWord(w)}
                              aria-label={`Copy ${w}`}
                              className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] border border-amber/40 hover:bg-amber/20 cursor-pointer"
                            >
                              {copiedWord === w ? (
                                <Check className="h-2.5 w-2.5" />
                              ) : (
                                <Copy className="h-2.5 w-2.5" />
                              )}
                              <span>{copiedWord === w ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {Object.entries(rhymeSuggestions.synonymsBySyllables).length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-text-muted">
                        Synonyms by Syllables
                      </p>
                      {Object.entries(rhymeSuggestions.synonymsBySyllables).map(([syl, words]) => (
                        <div key={syl} className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-mono text-text-muted w-10">
                            {syl} syl:
                          </span>
                          {words.map((w) => (
                            <div
                              key={w}
                              className="inline-flex items-center gap-1 rounded-md border border-line bg-ink-soft px-2 py-0.5 text-xs text-text"
                            >
                              <span>{w}</span>
                              {activeWordRange && (
                                <button
                                  type="button"
                                  onClick={() => handleReplaceRhymeWord(w)}
                                  aria-label={`Replace word with ${w}`}
                                  className="rounded px-1 py-0.5 text-[10px] font-semibold bg-mint text-ink hover:brightness-105 cursor-pointer"
                                >
                                  Replace
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleCopyRhymeWord(w)}
                                aria-label={`Copy ${w}`}
                                className="rounded px-1 py-0.5 text-[10px] text-text-muted hover:text-text cursor-pointer"
                              >
                                {copiedWord === w ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Flow Check Modal/Sheet */}
      {openSheet === 'flow' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Flow Check"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheet(null)
          }}
        >
          <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated p-4 max-h-[82dvh] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-text">Flow Check</h2>
              <button
                type="button"
                aria-label="Close Flow Check"
                onClick={() => setOpenSheet(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-text-muted hover:text-text cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-3">
              {!liveFlow.combined ? (
                <p className="text-xs text-text-muted">Write a few lines first to run Flow Check.</p>
              ) : (
                <>
                  {liveFlow.combined.clicheHits.length > 0 && (
                    <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 space-y-1">
                      <p className="text-xs font-semibold text-danger">
                        Cliché alerts ({liveFlow.combined.clicheHits.length})
                      </p>
                      {liveFlow.combined.clicheHits.slice(0, 6).map((hit, idx) => (
                        <p key={`${hit.term}-${hit.lineIndex}-${idx}`} className="text-[11px] text-text">
                          Line {hit.lineIndex}: <span className="font-mono text-danger">{hit.term}</span> (
                          {hit.familyLabel})
                        </p>
                      ))}
                    </div>
                  )}

                  {liveFlow.combined.syllableNotes.length > 0 && (
                    <ul className="space-y-1 text-[11px] text-amber">
                      {liveFlow.combined.syllableNotes.map((note, idx) => (
                        <li key={idx}>• {note}</li>
                      ))}
                    </ul>
                  )}

                  <div className="space-y-1 font-mono text-xs">
                    {liveFlow.lines.map((line, idx) => {
                      const info = liveFlow.lineInfo.get(idx)
                      if (!line.trim()) return null
                      return (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-3 border-b border-line/40 py-1"
                        >
                          <span className="text-text-muted break-words">{line}</span>
                          {info && (
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                info.isOutlier
                                  ? 'bg-danger/20 text-danger'
                                  : 'bg-ink-soft text-mint'
                              }`}
                            >
                              {info.syllables} syl
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      <GlossarySheet
        open={glossaryOpen}
        onClose={() => setGlossaryOpen(false)}
        onAddTerm={(term) =>
          updateActiveDraft({
            targetGenreMood: appendStyleTerm(activeDraft.targetGenreMood ?? '', term),
          })
        }
      />

      <FieldWandSheet
        request={wandRequest}
        onClose={() => setWandRequest(null)}
        onProposeChange={handlePropose}
      />

      {!onProposeChange && (
        <ReviewChangesSheet
          change={localPendingChange}
          onAccept={(accepted) => {
            accepted.onApply?.(accepted)
            setLocalPendingChange(null)
          }}
          onReject={() => setLocalPendingChange(null)}
        />
      )}
    </div>
  )
}
