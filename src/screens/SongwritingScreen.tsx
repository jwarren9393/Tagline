import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Archive,
  BookOpen,
  Mic,
  Pause,
  Play,
  Plus,
  Square,
  Trash2,
} from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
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
import { RhymeHelper } from '@/services/rhymeHelper'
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
import type { SongwritingDraft, VoiceMemoRecord } from '@/types/tagline'

export interface SongwritingScreenProps {
  onRecordingChange?: (recording: boolean) => void
  metronomeToggleSignal?: number
}

export function SongwritingScreen({
  onRecordingChange,
  metronomeToggleSignal = 0,
}: SongwritingScreenProps) {
  const [drafts, setDrafts] = useState<SongwritingDraft[]>([])
  const [activeDraft, setActiveDraft] = useState<SongwritingDraft | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [loading, setLoading] = useState(true)

  // Panels
  const [showFlowCheck, setShowFlowCheck] = useState(false)
  const [showRhymeHelper, setShowRhymeHelper] = useState(false)
  const [showBoneyard, setShowBoneyard] = useState(true)

  // Rhyme lookup
  const [rhymeQuery, setRhymeQuery] = useState('')
  const [activeWordRange, setActiveWordRange] = useState<WordRange | null>(null)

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
          nextUrls[memo.id] = URL.createObjectURL(memo.blob)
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
        setActiveDraft(existing[0])
        await loadMemos(existing[0].id)
      } else {
        const fresh = await saveDraft(createBlankDraft('First Draft'))
        if (!active) return
        setDrafts([fresh])
        setActiveDraft(fresh)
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
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
    }
    saveTimerRef.current = window.setTimeout(() => {
      void (async () => {
        const saved = await saveDraft(draft)
        setDrafts((prev) => {
          const rest = prev.filter((d) => d.id !== saved.id)
          return [saved, ...rest]
        })
        setSaveState('saved')
      })()
    }, 350)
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

  const handleToggleMetronome = useCallback(async () => {
    const engine = engineRef.current
    if (!engine) return
    if (engine.isRunning) {
      engine.stop()
      setMetroRunning(false)
      return
    }
    engine.setBpm(clampBpm(activeDraft?.bpm ?? DEFAULT_BPM))
    const ok = await engine.start()
    setMetroRunning(ok)
  }, [activeDraft?.bpm])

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
    const fresh = await saveDraft(createBlankDraft(`Draft ${drafts.length + 1}`))
    setDrafts((prev) => [fresh, ...prev])
    setActiveDraft(fresh)
    setSaveState('saved')
    await loadMemos(fresh.id)
  }

  const handleSelectDraft = async (draftId: string) => {
    const target = drafts.find((d) => d.id === draftId)
    if (!target) return
    setActiveDraft(target)
    engineRef.current?.setBpm(clampBpm(target.bpm ?? DEFAULT_BPM))
    await loadMemos(target.id)
  }

  const handleDeleteDraft = async () => {
    if (!activeDraft) return
    const targetId = activeDraft.id
    await deleteDraftWithMemos(targetId)
    revokeAllMemoUrls()
    const remaining = drafts.filter((d) => d.id !== targetId)
    if (remaining.length > 0) {
      setDrafts(remaining)
      setActiveDraft(remaining[0])
      await loadMemos(remaining[0].id)
    } else {
      const fresh = await saveDraft(createBlankDraft('Untitled Draft'))
      setDrafts([fresh])
      setActiveDraft(fresh)
      setMemos([])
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

  const handleOpenRhymeAtCursor = () => {
    setShowRhymeHelper(true)
    if (!activeDraft) return
    const el = lyricsRef.current
    if (!el) return
    const found = extractWordAtSelection(activeDraft.lyrics, el.selectionStart, el.selectionEnd)
    if (found) {
      setActiveWordRange(found)
      setRhymeQuery(found.word)
    }
  }

  const handleApplyRhymeWord = (word: string) => {
    if (!activeDraft) return
    if (activeWordRange) {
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
    } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(word)
    }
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

  const flowAnalysis = useMemo(() => {
    if (!activeDraft || !showFlowCheck) return null
    const sylFeedback = SyllableAnalyzer.analyze(activeDraft.lyrics)
    const combined = ClicheDetector.combineWithSyllables(activeDraft.lyrics, sylFeedback)
    const lineInfo = SyllableAnalyzer.analyzeLines(activeDraft.lyrics)
    return { combined, lineInfo, lines: activeDraft.lyrics.split('\n') }
  }, [activeDraft, showFlowCheck])

  const rhymeSuggestions = useMemo(() => RhymeHelper.lookup(rhymeQuery), [rhymeQuery])

  if (loading || !activeDraft) {
    return (
      <section className="rounded-xl border border-line bg-ink-elevated p-6 text-sm text-text-muted">
        Loading songwriting studio…
      </section>
    )
  }

  const bpm = clampBpm(activeDraft.bpm ?? DEFAULT_BPM)

  return (
    <div className="space-y-4">
      {/* Draft toolbar */}
      <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select draft"
            value={activeDraft.id}
            onChange={(e) => void handleSelectDraft(e.target.value)}
            className="studio-input flex-1 min-w-[160px] text-xs py-2"
          >
            {drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title || 'Untitled Draft'}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleCreateDraft()}
            className="studio-btn-outline text-xs py-2 px-3"
          >
            <Plus className="h-3.5 w-3.5 text-amber" />
            New
          </button>
          <button
            type="button"
            onClick={() => void handleDeleteDraft()}
            className="studio-btn-outline text-xs py-2 px-2.5 text-danger"
            aria-label="Delete draft"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            aria-label="Draft title"
            value={activeDraft.title}
            onChange={(e) => updateActiveDraft({ title: e.target.value })}
            placeholder="Draft title…"
            className="studio-input font-display text-base font-semibold py-2"
          />
          <span
            className="shrink-0 text-[11px] font-medium text-text-muted w-14 text-right"
            aria-live="polite"
          >
            {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : ''}
          </span>
        </div>

        {/* One-tap Suno structure tags */}
        <div className="flex flex-wrap gap-1.5">
          {SUNO_QUICK_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => handleInsertTag(tag)}
              className="rounded-md border border-line bg-ink-soft px-2 py-1 text-[11px] font-mono text-text-muted hover:text-text hover:border-amber transition-colors cursor-pointer"
            >
              {tag}
            </button>
          ))}
        </div>

        <textarea
          ref={lyricsRef}
          aria-label="Draft lyrics"
          rows={10}
          value={activeDraft.lyrics}
          onChange={(e) => updateActiveDraft({ lyrics: e.target.value })}
          placeholder="Write your verses, hooks, and ad-libs here…"
          className="studio-input font-mono text-xs leading-relaxed"
        />

        {/* Tool toggles */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={showFlowCheck}
            onClick={() => setShowFlowCheck((v) => !v)}
            className={`studio-btn-outline text-xs py-1.5 px-3 ${
              showFlowCheck ? 'border-amber text-amber' : ''
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Flow Check
          </button>
          <button
            type="button"
            aria-pressed={showRhymeHelper}
            onClick={() => {
              if (!showRhymeHelper) {
                handleOpenRhymeAtCursor()
              } else {
                setShowRhymeHelper(false)
              }
            }}
            className={`studio-btn-outline text-xs py-1.5 px-3 ${
              showRhymeHelper ? 'border-mint text-mint' : ''
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Rhyme Helper
          </button>
          <button
            type="button"
            aria-pressed={showBoneyard}
            onClick={() => setShowBoneyard((v) => !v)}
            className={`studio-btn-outline text-xs py-1.5 px-3 ${
              showBoneyard ? 'border-amber-dim text-text' : ''
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            Boneyard
          </button>
        </div>
      </section>

      {/* Flow Check */}
      {showFlowCheck && flowAnalysis && (
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
          <h3 className="font-display text-base font-semibold text-text">Flow Check</h3>
          {flowAnalysis.combined.clicheHits.length > 0 && (
            <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 space-y-1">
              <p className="text-xs font-semibold text-danger">
                Cliché alerts ({flowAnalysis.combined.clicheHits.length})
              </p>
              {flowAnalysis.combined.clicheHits.slice(0, 6).map((hit, idx) => (
                <p key={`${hit.term}-${hit.lineIndex}-${idx}`} className="text-[11px] text-text">
                  Line {hit.lineIndex}: <span className="font-mono text-danger">{hit.term}</span> (
                  {hit.familyLabel})
                </p>
              ))}
            </div>
          )}

          {flowAnalysis.combined.syllableNotes.length > 0 && (
            <ul className="space-y-1 text-[11px] text-amber">
              {flowAnalysis.combined.syllableNotes.map((note, idx) => (
                <li key={idx}>• {note}</li>
              ))}
            </ul>
          )}

          <div className="space-y-1 font-mono text-xs">
            {flowAnalysis.lines.map((line, idx) => {
              const info = flowAnalysis.lineInfo.get(idx)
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
        </section>
      )}

      {/* Rhyme Helper */}
      {showRhymeHelper && (
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-text">Rhyme Helper</h3>
            <span className="text-[11px] text-text-muted">
              {activeWordRange ? `Replacing “${activeWordRange.word}”` : 'Tap a word to copy'}
            </span>
          </div>
          <input
            type="text"
            aria-label="Rhyme lookup word"
            value={rhymeQuery}
            onChange={(e) => {
              setRhymeQuery(e.target.value)
              setActiveWordRange(null)
            }}
            placeholder="Type a word (e.g., night, fire, rain)…"
            className="studio-input text-xs"
          />

          {!rhymeQuery.trim() ? (
            <p className="text-xs text-text-muted">
              Enter a word or place your cursor on a lyric word and press Rhyme Helper.
            </p>
          ) : rhymeSuggestions.isEmpty ? (
            <p className="text-xs text-text-muted">
              No offline suggestions found for “{rhymeSuggestions.query}”.
            </p>
          ) : (
            <div className="space-y-3">
              {rhymeSuggestions.perfectRhymes.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-mint mb-1.5">Perfect Rhymes</p>
                  <div className="flex flex-wrap gap-1.5">
                    {rhymeSuggestions.perfectRhymes.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => handleApplyRhymeWord(w)}
                        className="rounded-md border border-mint/30 bg-mint/10 px-2 py-1 text-xs text-mint hover:bg-mint/20 cursor-pointer"
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {rhymeSuggestions.slantRhymes.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-amber mb-1.5">Slant Rhymes</p>
                  <div className="flex flex-wrap gap-1.5">
                    {rhymeSuggestions.slantRhymes.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => handleApplyRhymeWord(w)}
                        className="rounded-md border border-amber/30 bg-amber/10 px-2 py-1 text-xs text-amber hover:bg-amber/20 cursor-pointer"
                      >
                        {w}
                      </button>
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
                        <button
                          key={w}
                          type="button"
                          onClick={() => handleApplyRhymeWord(w)}
                          className="rounded-md border border-line bg-ink-soft px-2 py-0.5 text-xs text-text hover:border-amber cursor-pointer"
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Boneyard Scratchpad */}
      {showBoneyard && (
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2">
          <h3 className="font-display text-base font-semibold text-text">Boneyard</h3>
          <p className="text-[11px] text-text-muted">
            Spare lines, cut hooks, and stray imagery saved with this draft.
          </p>
          <AutoGrowTextarea
            aria-label="Boneyard scratchpad"
            minRows={3}
            value={activeDraft.boneyard ?? ''}
            onChange={(e) => updateActiveDraft({ boneyard: e.target.value })}
            placeholder="Drop spare lines here…"
            className="text-xs font-mono"
          />
        </section>
      )}

      {/* Metronome & Tap Tempo */}
      <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-text">Metronome</h3>
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {[0, 1, 2, 3].map((beat) => (
              <span
                key={beat}
                className={`h-2.5 w-2.5 rounded-full transition-colors ${
                  metroRunning && currentBeat === beat
                    ? beat === 0
                      ? 'bg-amber'
                      : 'bg-mint'
                    : 'bg-line'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleMetronome()}
            className={metroRunning ? 'studio-btn-outline text-xs' : 'studio-btn-primary text-xs'}
          >
            {metroRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {metroRunning ? 'Stop' : 'Start'}
          </button>
          <button
            type="button"
            onClick={handleTapTempo}
            className="studio-btn-outline text-xs"
          >
            Tap Tempo
          </button>
          <div className="flex items-center gap-2 flex-1 min-w-[140px]">
            <input
              type="range"
              aria-label="Tempo BPM"
              min={MIN_BPM}
              max={MAX_BPM}
              value={bpm}
              onChange={(e) => handleBpmChange(Number(e.target.value))}
              className="flex-1 accent-amber"
            />
            <span className="font-mono text-xs text-text w-14 text-right">{bpm} BPM</span>
          </div>
        </div>
      </section>

      {/* Voice Memos */}
      <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-text">Voice Memos</h3>
            <p className="text-[11px] text-text-muted">
              Saved locally with this draft in IndexedDB.
            </p>
          </div>
          {recording ? (
            <button
              type="button"
              onClick={stopRecording}
              className="studio-btn-outline border-danger text-danger text-xs"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop ({formatDurationMs(recordElapsedMs)})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startRecording()}
              className="studio-btn-primary text-xs"
            >
              <Mic className="h-3.5 w-3.5" />
              Record Memo
            </button>
          )}
        </div>

        {recordError && (
          <div
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {recordError}
          </div>
        )}

        {memos.length === 0 ? (
          <p className="text-xs text-text-muted">No voice memos recorded for this draft yet.</p>
        ) : (
          <ul className="space-y-2">
            {memos.map((memo) => (
              <li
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
                    className="studio-btn-outline text-xs py-1 px-2 text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {memoUrls[memo.id] && (
                  <audio controls src={memoUrls[memo.id]} className="w-full h-9" />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
