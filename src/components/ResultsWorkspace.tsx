import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookmarkPlus,
  ChevronDown,
  Copy,
  Download,
  History,
  Loader2,
  MoreHorizontal,
  Plus,
  Redo2,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
import { CollapsibleSection } from '@/components/CollapsibleSection'
import { EvalPanel, type ReviewApplySelection } from '@/components/EvalPanel'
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
import {
  downloadTextFile,
  encodeSessionFile,
  safeFileBase,
} from '@/backup/exportService'
import { db } from '@/db/taglineDb'
import { SunoLimits, type SunoCharGauge } from '@/services/sunoLimits'
import {
  collectSessionReviews,
  getDescriptiveVersionLabel,
  getReviewForVersion,
  isSameResultSnapshot,
  summarizeVersionDiff,
} from '@/services/versionHistory'
import type {
  GenerationResult,
  GenerationSession,
  SongIdea,
  SongVersion,
  VibeProfile,
} from '@/types/tagline'

interface ResultsWorkspaceProps {
  session: GenerationSession
  onUpdateResult: (
    next: GenerationResult,
    snapshot?: { label: string; source: SongVersion['source'] },
  ) => void
  onUpdateMeta?: (patch: Partial<Pick<GenerationSession, 'tags'>>) => void
  onUndo: () => void
  onRedo: () => void
  canUndo: boolean
  canRedo: boolean
  onSelectVersion: (version: SongVersion) => void
  onDeleteVersion?: (versionId: string) => void
  onKeepCurrentOnly?: () => void
  onRunJudge: () => Promise<void>
  onRefineWholeSong: (message: string, label?: string) => Promise<string>
  onApplyReviewSelection?: (selection: ReviewApplySelection) => Promise<void>
  onProposeChange?: (change: PendingSongChange) => void
  onRegeneratePrompt: (idea: SongIdea) => void
  onEditAsNewIdea: (idea: SongIdea) => void
  onNewBlankSession?: () => void
  busyAction: string | null
}

function GaugePill({ gauge }: { gauge: SunoCharGauge }) {
  const color =
    gauge.level === 'overLimit'
      ? 'text-danger border-danger/50 bg-danger/10'
      : gauge.level === 'warning'
        ? 'text-amber border-amber/50 bg-amber/10'
        : 'text-text-muted border-line bg-ink-soft'
  return (
    <span className={`rounded px-1.5 py-0.5 text-[11px] font-mono border ${color}`}>
      {gauge.label}
    </span>
  )
}

function formatShortTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function ResultsWorkspace({
  session,
  onUpdateResult,
  onUpdateMeta,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onSelectVersion,
  onDeleteVersion,
  onKeepCurrentOnly,
  onRunJudge,
  onRefineWholeSong,
  onApplyReviewSelection,
  onProposeChange,
  onRegeneratePrompt,
  onEditAsNewIdea,
  onNewBlankSession,
  busyAction,
}: ResultsWorkspaceProps) {
  const { result, idea } = session
  const versions = useMemo(() => session.versions ?? [], [session.versions])
  const tags = session.tags ?? []
  const isRescue = idea.mode === 'rescue' || Boolean(idea.rescue)

  const [moreOpen, setMoreOpen] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [tagInput, setTagInput] = useState('')

  // Contextual AI Wand state
  const [wandRequest, setWandRequest] = useState<FieldWandRequest | null>(null)
  const [localPendingChange, setLocalPendingChange] = useState<PendingSongChange | null>(null)
  const [glossaryOpen, setGlossaryOpen] = useState(false)

  // Compact "Refine whole song" modal
  const [wholeSongOpen, setWholeSongOpen] = useState(false)
  const [wholeSongPrompt, setWholeSongPrompt] = useState('')
  const [wholeSongError, setWholeSongError] = useState<string | null>(null)

  const moreMenuRef = useRef<HTMLDivElement | null>(null)
  const versionsMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!moreOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [moreOpen])

  useEffect(() => {
    if (!versionsOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (versionsMenuRef.current && !versionsMenuRef.current.contains(event.target as Node)) {
        setVersionsOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [versionsOpen])

  const lyricsGauge = SunoLimits.evaluateLyrics(result.lyrics)
  const styleGauge = SunoLimits.evaluateStyle(result.stylePrompt)
  const excludeGauge = SunoLimits.evaluateExclude(result.excludeStyles)

  const allSessionReviews = useMemo(
    () => collectSessionReviews(result.llmJudge, session.reviewHistory),
    [result.llmJudge, session.reviewHistory],
  )
  const activeVersionIndex = useMemo(
    () => versions.findIndex((v) => isSameResultSnapshot(v, result)),
    [versions, result],
  )
  const activeVersion = activeVersionIndex >= 0 ? versions[activeVersionIndex] : null
  const activeVersionNumber = activeVersionIndex >= 0 ? activeVersionIndex + 1 : null

  const showNotice = (msg: string) => {
    setNotice(msg)
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 2600)
  }

  function proposeChange(change: PendingSongChange): void {
    if (onProposeChange) {
      onProposeChange(change)
      return
    }
    setLocalPendingChange(change)
  }

  function openSessionWand(field: 'title' | 'lyrics' | 'style' | 'exclude', label: string): void {
    const currentValue =
      field === 'title'
        ? result.title
        : field === 'lyrics'
          ? result.lyrics
          : field === 'style'
            ? result.stylePrompt
            : result.excludeStyles

    setWandRequest({
      field,
      label,
      currentValue,
      baseResult: result,
      context: {
        title: result.title,
        lyrics: result.lyrics,
        stylePrompt: result.stylePrompt,
        excludeStyles: result.excludeStyles,
        idea: idea.rawIdea,
        realDetails: idea.realDetails,
        voiceRegister: idea.voiceRegister,
        genreLabel: idea.genre?.label,
        styleSeed: idea.genre?.styleSeed,
        moods: idea.moods,
        targetBpm: idea.targetBpm,
        inspiration: idea.inspiration,
        referenceVibes: idea.referenceVibes,
        constraints: idea.constraints,
      },
    })
  }

  async function copyField(label: string, text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text)
      showNotice(`Copied ${label}.`)
    } catch {
      showNotice(`Could not copy ${label}.`)
    }
  }

  async function handleSaveVibe(): Promise<void> {
    const now = new Date().toISOString()
    const profile: VibeProfile = {
      id: `vibe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: result.title.trim() || 'Saved Vibe',
      styleSeed: result.stylePrompt.trim(),
      excludeSeed: result.excludeStyles.trim() || undefined,
      genreId: idea.genreId ?? null,
      moods: idea.moods ?? [],
      ...(idea.voiceRegister && idea.voiceRegister !== 'auto'
        ? { voiceRegister: idea.voiceRegister }
        : {}),
      createdAt: now,
      updatedAt: now,
    }
    await db.vibeVault.put(profile)
    setMoreOpen(false)
    showNotice(`Saved “${profile.name}” to Vibe Vault.`)
  }

  function handleExportSession(): void {
    const filename = `${safeFileBase(result.title || 'session')}.tagline.json`
    downloadTextFile(filename, encodeSessionFile(session), 'application/json')
    setMoreOpen(false)
    showNotice('Exported .tagline.json session.')
  }

  function handleAddTag(): void {
    const nextTag = tagInput.trim().replace(/^#/, '')
    if (!nextTag || tags.includes(nextTag)) {
      setTagInput('')
      return
    }
    onUpdateMeta?.({ tags: [...tags, nextTag] })
    setTagInput('')
  }

  function handleRemoveTag(target: string): void {
    onUpdateMeta?.({ tags: tags.filter((t) => t !== target) })
  }

  async function handleWholeSongSubmit(): Promise<void> {
    const trimmed = wholeSongPrompt.trim()
    if (!trimmed || busyAction) return
    setWholeSongError(null)
    try {
      await onRefineWholeSong(trimmed, 'Refine whole song')
      setWholeSongPrompt('')
      setWholeSongOpen(false)
    } catch (err) {
      setWholeSongError(err instanceof Error ? err.message : 'Whole-song refinement failed.')
    }
  }

  async function handleApplyReview(selection: ReviewApplySelection): Promise<void> {
    if (onApplyReviewSelection) {
      await onApplyReviewSelection(selection)
      return
    }
    // Fallback if parent didn't pass onApplyReviewSelection
    const proposedResult: GenerationResult = {
      ...result,
      ...(selection.styleRewrite ? { stylePrompt: selection.styleRewrite } : {}),
      ...(selection.excludeRewrite ? { excludeStyles: selection.excludeRewrite } : {}),
      ...(selection.pickedTitle ? { title: selection.pickedTitle } : {}),
    }
    if (selection.fixes.length === 0) {
      proposeChange({
        id: `review_${Date.now()}`,
        label: 'Apply AI Review changes',
        source: 'refine',
        baseResult: result,
        proposedResult,
        titleSuggestions: selection.titleSuggestions,
      })
      return
    }
    const bullets = selection.fixes.map((f, i) => `${i + 1}. ${f}`).join('\n')
    await onRefineWholeSong(
      `Apply these AI Review suggestions:\n${bullets}`,
      'Apply AI Review suggestions',
    )
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div
          role="status"
          className="rounded-lg border border-mint/40 bg-mint/10 px-3 py-2 text-xs text-mint"
        >
          {notice}
        </div>
      )}

      {/* Compact Session action bar: Refine whole song | Undo/Redo | Versions | ⋯ More */}
      <section className="rounded-xl border border-line bg-ink-elevated px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => {
              setWholeSongError(null)
              setWholeSongOpen(true)
            }}
            className="studio-btn-outline text-xs py-1.5 px-3 shrink-0 border-amber/50 text-amber hover:bg-amber/10"
          >
            {busyAction === 'chat' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Refine whole song
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              aria-label="Undo"
              className="studio-btn-outline p-2"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              aria-label="Redo"
              className="studio-btn-outline p-2"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            {versions.length > 0 && (
              <div ref={versionsMenuRef} className="relative">
                <button
                  type="button"
                  aria-label="Version history"
                  aria-expanded={versionsOpen}
                  onClick={() => {
                    setMoreOpen(false)
                    setVersionsOpen((v) => !v)
                  }}
                  className="studio-btn-outline py-1.5 px-2.5 text-xs whitespace-nowrap"
                >
                  <History className="h-3.5 w-3.5 text-text-muted shrink-0" />
                  <span>Versions ({versions.length})</span>
                  <ChevronDown className="h-3 w-3 text-text-muted shrink-0" />
                </button>

                {versionsOpen && (
                  <div
                    role="menu"
                    aria-label="Saved versions"
                    className="absolute right-0 mt-2 w-80 max-w-[90vw] z-30 rounded-xl border border-line bg-ink-elevated shadow-xl p-2 space-y-2"
                  >
                    <ul className="max-h-64 overflow-y-auto space-y-1">
                      {versions.map((v, i) => {
                        const isCurrent = isSameResultSnapshot(v, result)
                        const diffSummary = i > 0 ? summarizeVersionDiff(versions[i - 1], v) : ''
                        const displayLabel = diffSummary ? `${v.label} (${diffSummary})` : v.label
                        const versionReview = getReviewForVersion(allSessionReviews, v.id)
                        const reviewScore =
                          versionReview && versionReview.maxScore > 0
                            ? Math.round((versionReview.score / versionReview.maxScore) * 100)
                            : null
                        return (
                          <li
                            key={v.id}
                            className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                              isCurrent ? 'bg-mint/10 border border-mint/30' : 'hover:bg-ink-soft'
                            }`}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onSelectVersion(v)
                                setVersionsOpen(false)
                              }}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-medium text-text truncate">
                                  v{i + 1} · {displayLabel}
                                </span>
                                {reviewScore !== null && (
                                  <span
                                    title={`AI Review score: ${reviewScore}%`}
                                    className="shrink-0 rounded-full border border-line bg-ink-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-muted leading-none"
                                  >
                                    {reviewScore}
                                  </span>
                                )}
                                {isCurrent && (
                                  <span className="shrink-0 rounded-full border border-mint/40 bg-mint/15 px-1.5 py-0.5 text-[10px] font-semibold text-mint leading-none">
                                    Current
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-text-muted">
                                {formatShortTime(v.createdAt)}
                              </div>
                            </button>
                            {versions.length > 1 && onDeleteVersion && (
                              <button
                                type="button"
                                aria-label={`Delete version ${v.label}`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onDeleteVersion(v.id)
                                  showNotice(`Deleted “${v.label}”.`)
                                }}
                                className="p-1.5 rounded-md text-text-muted hover:text-danger hover:bg-danger/10 cursor-pointer shrink-0"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </li>
                        )
                      })}
                    </ul>

                    {versions.length > 1 && onKeepCurrentOnly && (
                      <div className="border-t border-line pt-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onKeepCurrentOnly()
                            setVersionsOpen(false)
                            showNotice('Cleared older versions. Kept current only.')
                          }}
                          className="w-full flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-amber hover:bg-amber/10 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          Keep current only
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                aria-label="More actions"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
                className="studio-btn-outline p-2"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>

              {moreOpen && (
                <div
                  role="menu"
                  aria-label="Session actions"
                  className="absolute right-0 mt-2 w-72 max-w-[85vw] z-30 rounded-xl border border-line bg-ink-elevated shadow-xl p-2 space-y-2"
                >
                  <div className="space-y-1">
                    {onNewBlankSession && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false)
                          onNewBlankSession()
                        }}
                        className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-text hover:bg-ink-soft cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5 text-mint shrink-0" />
                        New blank session
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportSession}
                      className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-text hover:bg-ink-soft cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-text-muted shrink-0" />
                      Export .tagline.json
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleSaveVibe()}
                      className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-text hover:bg-ink-soft cursor-pointer"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5 text-mint shrink-0" />
                      Save vibe
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={Boolean(busyAction)}
                      onClick={() => {
                        setMoreOpen(false)
                        onRegeneratePrompt(idea)
                      }}
                      className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-text hover:bg-ink-soft disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-amber shrink-0" />
                      {isRescue ? 'Re-rescue' : 'Regenerate'}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false)
                        onEditAsNewIdea(idea)
                      }}
                      className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-text hover:bg-ink-soft cursor-pointer"
                    >
                      <Wand2 className="h-3.5 w-3.5 text-text-muted shrink-0" />
                      {isRescue ? 'Edit rescue paste' : 'Edit as new idea'}
                    </button>
                  </div>

                  {/* Session Tags */}
                  <div className="border-t border-line pt-2 px-1.5 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Tag className="h-3.5 w-3.5 text-text-muted shrink-0" />
                      {tags.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => handleRemoveTag(t)}
                          aria-label={`Remove tag ${t}`}
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-ink-soft px-2 py-0.5 text-[11px] text-text hover:border-danger cursor-pointer"
                        >
                          #{t}
                          <X className="h-2.5 w-2.5 text-text-muted" />
                        </button>
                      ))}
                      <form
                        className="inline-flex items-center gap-1"
                        onSubmit={(e) => {
                          e.preventDefault()
                          handleAddTag()
                        }}
                      >
                        <input
                          type="text"
                          aria-label="Add tag"
                          value={tagInput}
                          onChange={(e) => setTagInput(e.target.value)}
                          placeholder="Add tag…"
                          className="w-24 rounded-full border border-line bg-ink-soft px-2.5 py-0.5 text-[11px] text-text placeholder:text-text-muted focus:outline-none focus:border-amber"
                        />
                        {tagInput.trim() && (
                          <button
                            type="submit"
                            className="rounded-full bg-amber px-2 py-0.5 text-[10px] font-semibold text-ink cursor-pointer"
                          >
                            Add
                          </button>
                        )}
                      </form>
                    </div>
                  </div>

                  {/* AI pass summary notes */}
                  {result.notes && result.notes.trim().length > 0 && (
                    <div className="border-t border-line pt-2 px-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted mb-1">
                        Pass notes
                      </div>
                      <p className="text-xs text-text-muted leading-relaxed">
                        {result.notes}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Single clean scrollable workspace matched to Suno: Lyrics -> Style -> Exclude -> Title -> AI Review */}
      <CollapsibleSection
        title={<span className="text-sm font-semibold text-text">Lyrics</span>}
        toggleLabel="Toggle Lyrics section"
        actions={
          <>
            <GaugePill gauge={lyricsGauge} />
            <WandButton
              label="Lyrics"
              disabled={Boolean(busyAction)}
              onClick={() => openSessionWand('lyrics', 'Lyrics')}
            />
            <button
              type="button"
              aria-label="Copy Lyrics"
              onClick={() => copyField('Lyrics', result.lyrics)}
              className="studio-btn-outline text-xs py-1 px-2"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Copy</span>
            </button>
          </>
        }
      >
        <AutoGrowTextarea
          id="result-lyrics"
          aria-label="Lyrics"
          minRows={10}
          value={result.lyrics}
          onChange={(e) => onUpdateResult({ ...result, lyrics: e.target.value })}
          placeholder="[Verse 1]&#10;Write or paste your lyrics here…"
          className="font-mono text-xs leading-relaxed"
        />
      </CollapsibleSection>

      <CollapsibleSection
        title={<span className="text-sm font-semibold text-text">Style Prompt</span>}
        toggleLabel="Toggle Style Prompt section"
        actions={
          <>
            <GaugePill gauge={styleGauge} />
            <GlossaryButton
              label="Musical Terms Glossary for Style Prompt"
              onClick={() => setGlossaryOpen(true)}
            />
            <WandButton
              label="Style Prompt"
              disabled={Boolean(busyAction)}
              onClick={() => openSessionWand('style', 'Style Prompt')}
            />
            <button
              type="button"
              aria-label="Copy Style Prompt"
              onClick={() => copyField('Style', result.stylePrompt)}
              className="studio-btn-outline text-xs py-1 px-2"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Copy</span>
            </button>
          </>
        }
      >
        <AutoGrowTextarea
          id="result-style"
          aria-label="Style Prompt"
          minRows={3}
          value={result.stylePrompt}
          onChange={(e) => onUpdateResult({ ...result, stylePrompt: e.target.value })}
          placeholder="e.g., indie rock, dry drums, close-mic baritone, 96 BPM"
        />
      </CollapsibleSection>

      <CollapsibleSection
        title={<span className="text-sm font-semibold text-text">Exclude Styles</span>}
        toggleLabel="Toggle Exclude Styles section"
        actions={
          <>
            <GaugePill gauge={excludeGauge} />
            <WandButton
              label="Exclude Styles"
              disabled={Boolean(busyAction)}
              onClick={() => openSessionWand('exclude', 'Exclude Styles')}
            />
            <button
              type="button"
              aria-label="Copy Exclude Styles"
              onClick={() => copyField('Exclude Styles', result.excludeStyles)}
              className="studio-btn-outline text-xs py-1 px-2"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Copy</span>
            </button>
          </>
        }
      >
        <AutoGrowTextarea
          id="result-exclude"
          aria-label="Exclude Styles"
          minRows={2}
          value={result.excludeStyles}
          onChange={(e) => onUpdateResult({ ...result, excludeStyles: e.target.value })}
          placeholder="e.g., metal, autotune, glossy pop"
        />
      </CollapsibleSection>

      <section className="rounded-xl border border-line bg-ink-elevated px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="result-title"
            className="text-sm font-semibold text-text"
          >
            Title
          </label>
          <div className="flex items-center gap-1.5 shrink-0">
            <WandButton
              label="Song title"
              disabled={Boolean(busyAction)}
              onClick={() => openSessionWand('title', 'Title')}
            />
            <button
              type="button"
              onClick={() => copyField('Title', result.title)}
              className="studio-btn-outline text-xs py-1 px-2"
              aria-label="Copy title"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Copy</span>
            </button>
          </div>
        </div>
        <input
          id="result-title"
          aria-label="Song title"
          value={result.title}
          onChange={(e) => onUpdateResult({ ...result, title: e.target.value })}
          placeholder="Song title"
          className="studio-input font-display text-lg font-semibold py-1.5"
        />
      </section>

      <EvalPanel
        llmJudge={result.llmJudge}
        reviewHistory={session.reviewHistory}
        versions={versions}
        activeVersionId={activeVersion?.id ?? null}
        activeVersionNumber={activeVersionNumber}
        currentStyle={result.stylePrompt}
        currentExclude={result.excludeStyles}
        judgeRunning={busyAction === 'judge'}
        applyRunning={busyAction === 'chat'}
        onRunJudge={onRunJudge}
        onApplySelection={(selection) => void handleApplyReview(selection)}
      />

      {/* Compact "Refine whole song" modal */}
      {wholeSongOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="refine-whole-song-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/80 p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && busyAction !== 'chat') {
              setWholeSongOpen(false)
            }
          }}
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated shadow-2xl overflow-hidden flex flex-col">
            <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-line">
              <div>
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-amber shrink-0" />
                  <h2
                    id="refine-whole-song-title"
                    className="font-display text-lg font-semibold text-text leading-tight"
                  >
                    Refine whole song
                  </h2>
                </div>
                <p className="text-xs text-text-muted mt-0.5">
                  Propose coordinated edits across Title, Lyrics, Style, and Exclude.
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction === 'chat'}
                onClick={() => setWholeSongOpen(false)}
                aria-label="Close refine whole song"
                className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-ink-soft cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <AutoGrowTextarea
                aria-label="Whole song direction"
                minRows={3}
                value={wholeSongPrompt}
                onChange={(e) => setWholeSongPrompt(e.target.value)}
                placeholder="e.g., Make the whole track darker and more stripped-back, slower groove, less polished chorus."
              />
              {wholeSongError && (
                <div
                  role="alert"
                  className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
                >
                  {wholeSongError}
                </div>
              )}
              <p className="text-[11px] text-text-muted">
                Every proposed edit opens in Review Changes so you can inspect and Accept or Reject.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-line">
              <button
                type="button"
                disabled={busyAction === 'chat'}
                onClick={() => setWholeSongOpen(false)}
                className="studio-btn-outline text-xs py-2 px-3.5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!wholeSongPrompt.trim() || busyAction === 'chat'}
                onClick={() => void handleWholeSongSubmit()}
                className="studio-btn-primary text-xs py-2 px-4"
              >
                {busyAction === 'chat' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Review edits
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Field Wand modal */}
      <GlossarySheet
        open={glossaryOpen}
        onClose={() => setGlossaryOpen(false)}
        onAddTerm={(term) =>
          onUpdateResult({
            ...result,
            stylePrompt: appendStyleTerm(result.stylePrompt, term),
          })
        }
      />

      <FieldWandSheet
        request={wandRequest}
        onClose={() => setWandRequest(null)}
        onProposeChange={proposeChange}
      />

      {/* Fallback local ReviewChangesSheet when used standalone outside App */}
      {!onProposeChange && (
        <ReviewChangesSheet
          change={localPendingChange}
          onAccept={(accepted) => {
            onUpdateResult(
              accepted.fromAiReview && result.llmJudge
                ? {
                    ...accepted.proposedResult,
                    llmJudge: {
                      ...result.llmJudge,
                      appliedAt: new Date().toISOString(),
                    },
                  }
                : accepted.proposedResult,
              {
                label: getDescriptiveVersionLabel(accepted.label),
                source: accepted.source,
              },
            )
            setLocalPendingChange(null)
          }}
          onReject={() => setLocalPendingChange(null)}
        />
      )}
    </div>
  )
}
