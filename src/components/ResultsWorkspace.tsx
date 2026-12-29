import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  Copy,
  Download,
  History,
  Loader2,
  MoreHorizontal,
  Plus,
  Redo2,
  RefreshCw,
  Send,
  Tag,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
import { EvalPanel } from '@/components/EvalPanel'
import {
  downloadTextFile,
  encodeSessionFile,
  safeFileBase,
} from '@/backup/exportService'
import { db } from '@/db/taglineDb'
import { extractSectionTags } from '@/services/diffService'
import { buildJudgeRefineMessage, normalizeJudgeItems } from '@/services/llmJudge'
import { SunoLimits, type SunoCharGauge } from '@/services/sunoLimits'
import { SyllableAnalyzer } from '@/services/syllableAnalyzer'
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
  onMakeMoreSpecific: () => Promise<void>
  onRegenerateSection: (sectionTag: string) => Promise<void>
  onRunJudge: () => Promise<void>
  onSendChat: (message: string, label?: string) => Promise<string>
  onRegeneratePrompt: (idea: SongIdea) => void
  onEditAsNewIdea: (idea: SongIdea) => void
  onNewBlankSession?: () => void
  busyAction: string | null
}

type ResultSubTab = 'editor' | 'chat'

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
  onMakeMoreSpecific,
  onRegenerateSection,
  onRunJudge,
  onSendChat,
  onRegeneratePrompt,
  onEditAsNewIdea,
  onNewBlankSession,
  busyAction,
}: ResultsWorkspaceProps) {
  const { result, idea } = session
  const versions = session.versions ?? []
  const tags = session.tags ?? []
  const isRescue = idea.mode === 'rescue' || Boolean(idea.rescue)

  const [tab, setTab] = useState<ResultSubTab>('editor')
  const [moreOpen, setMoreOpen] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [sectionTag, setSectionTag] = useState<string>('')
  const [chatInput, setChatInput] = useState('')
  const [chatReply, setChatReply] = useState<string | null>(null)
  const [includeReviewInChat, setIncludeReviewInChat] = useState(false)
  const [tagInput, setTagInput] = useState('')

  const judgeFixes = useMemo(
    () => normalizeJudgeItems(result.llmJudge?.fixes),
    [result.llmJudge?.fixes],
  )

  const fixSelectionKey = `${session.id}:${result.llmJudge?.ranAt ?? ''}:${judgeFixes.length}`
  const [fixSelectionState, setFixSelectionState] = useState<{
    key: string
    indices: number[]
  }>(() => ({ key: fixSelectionKey, indices: judgeFixes.map((_, i) => i) }))

  const selectedFixIndices = useMemo(
    () =>
      fixSelectionState.key === fixSelectionKey
        ? fixSelectionState.indices
        : judgeFixes.map((_, i) => i),
    [fixSelectionState, fixSelectionKey, judgeFixes],
  )

  const selectedFixItems = useMemo(() => {
    const selectedSet = new Set(selectedFixIndices)
    return judgeFixes.filter((_, i) => selectedSet.has(i))
  }, [judgeFixes, selectedFixIndices])

  function handleToggleFix(index: number): void {
    const base =
      fixSelectionState.key === fixSelectionKey
        ? fixSelectionState.indices
        : judgeFixes.map((_, i) => i)
    const next = base.includes(index)
      ? base.filter((i) => i !== index)
      : [...base, index].sort((a, b) => a - b)
    setFixSelectionState({ key: fixSelectionKey, indices: next })
  }

  function handleSetAllFixes(selected: boolean): void {
    setFixSelectionState({
      key: fixSelectionKey,
      indices: selected ? judgeFixes.map((_, i) => i) : [],
    })
  }

  async function handleApplySelectedFixes(fixes: string[]): Promise<void> {
    if (fixes.length === 0 || busyAction) return
    const prompt = buildJudgeRefineMessage(fixes)
    const reply = await onSendChat(prompt, 'Apply AI Review suggestions')
    if (reply) setChatReply(reply)
  }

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

  const sectionTags = useMemo(() => extractSectionTags(result.lyrics), [result.lyrics])
  const activeSectionTag =
    sectionTags.includes(sectionTag) ? sectionTag : (sectionTags[0] ?? '')

  const sylFeedback = useMemo(
    () => (result.lyrics.trim() ? SyllableAnalyzer.analyze(result.lyrics) : null),
    [result.lyrics],
  )

  const lyricsGauge = SunoLimits.evaluateLyrics(result.lyrics)
  const styleGauge = SunoLimits.evaluateStyle(result.stylePrompt)
  const excludeGauge = SunoLimits.evaluateExclude(result.excludeStyles)

  const showNotice = (msg: string) => {
    setNotice(msg)
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 2600)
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

  const canSendChat =
    !busyAction &&
    (chatInput.trim().length > 0 || (includeReviewInChat && selectedFixItems.length > 0))

  async function handleChatSubmit(): Promise<void> {
    if (!canSendChat) return
    const useReview = includeReviewInChat && selectedFixItems.length > 0
    const msg = useReview
      ? buildJudgeRefineMessage(selectedFixItems, chatInput)
      : chatInput.trim()
    const reply = await onSendChat(msg, 'Refine Chat rewrite')
    if (reply) setChatReply(reply)
    setChatInput('')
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

      {/* Compact Session header: Title + Copy | Undo/Redo | Versions | ⋯ More */}
      <section className="rounded-xl border border-line bg-ink-elevated p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[180px] flex items-center gap-1.5">
            <input
              aria-label="Song title"
              value={result.title}
              onChange={(e) => onUpdateResult({ ...result, title: e.target.value })}
              placeholder="Song title"
              className="studio-input font-display text-lg font-semibold py-1.5"
            />
            <button
              type="button"
              onClick={() => copyField('Title', result.title)}
              className="studio-btn-outline text-xs py-2 px-2.5 shrink-0"
              aria-label="Copy title"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>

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
                    className="absolute right-0 mt-2 w-72 max-w-[85vw] z-30 rounded-xl border border-line bg-ink-elevated shadow-xl p-2 space-y-2"
                  >
                    <ul className="max-h-64 overflow-y-auto space-y-1">
                      {versions.map((v, i) => {
                        const isCurrent =
                          v.lyrics === result.lyrics &&
                          v.stylePrompt === result.stylePrompt &&
                          v.excludeStyles === result.excludeStyles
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
                              <div className="font-medium text-text truncate">
                                {i + 1}. {v.label}
                              </div>
                              <div className="text-[10px] text-text-muted">
                                {formatShortTime(v.createdAt)}
                                {isCurrent ? ' · Current' : ''}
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

      {/* 2-tab workspace: Lyrics & Style | Refine Chat */}
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-ink-elevated p-1">
        {(
          [
            { id: 'editor', label: 'Lyrics & Style' },
            { id: 'chat', label: 'Refine Chat' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-amber text-ink'
                : 'text-text-muted hover:text-text hover:bg-ink-soft'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'editor' && (
        <div className="space-y-4">
          <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="result-lyrics" className="text-sm font-semibold text-text">
                Lyrics
              </label>
              <button
                type="button"
                onClick={() => copyField('Lyrics', result.lyrics)}
                className="studio-btn-outline text-xs py-1 px-2.5"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
            <AutoGrowTextarea
              id="result-lyrics"
              minRows={10}
              value={result.lyrics}
              onChange={(e) => onUpdateResult({ ...result, lyrics: e.target.value })}
              className="font-mono text-xs leading-relaxed"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <GaugePill gauge={lyricsGauge} />
              {sylFeedback && sylFeedback.sectionSummaries.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {sylFeedback.sectionSummaries.map((sec, idx) => (
                    <span
                      key={`${sec.tag}-${idx}`}
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-mono ${
                        sec.isInconsistent
                          ? 'border-amber/50 bg-amber/10 text-amber'
                          : 'border-mint/40 bg-mint/10 text-mint'
                      }`}
                    >
                      {sec.tag} {sec.min === sec.max ? `${sec.min}` : `${sec.min}–${sec.max}`} syl
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Rewrite controls directly under Lyrics box */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line/60">
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onMakeMoreSpecific}
                className="studio-btn-outline text-xs py-1.5"
              >
                {busyAction === 'specific' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 text-amber" />
                )}
                Make more specific
              </button>

              {activeSectionTag && (
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Section to regenerate"
                    value={activeSectionTag}
                    onChange={(e) => setSectionTag(e.target.value)}
                    className="studio-input py-1.5 text-xs w-auto"
                  >
                    {sectionTags.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => onRegenerateSection(activeSectionTag)}
                    className="studio-btn-outline text-xs py-1.5"
                  >
                    {busyAction === 'section' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-amber" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    Regen Section
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="result-style" className="text-sm font-semibold text-text">
                Style Prompt
              </label>
              <button
                type="button"
                onClick={() => copyField('Style', result.stylePrompt)}
                className="studio-btn-outline text-xs py-1 px-2.5"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
            <AutoGrowTextarea
              id="result-style"
              minRows={3}
              value={result.stylePrompt}
              onChange={(e) => onUpdateResult({ ...result, stylePrompt: e.target.value })}
            />
            <div className="pt-0.5">
              <GaugePill gauge={styleGauge} />
            </div>
          </section>

          <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="result-exclude" className="text-sm font-semibold text-text">
                Exclude Styles
              </label>
              <button
                type="button"
                onClick={() => copyField('Exclude Styles', result.excludeStyles)}
                className="studio-btn-outline text-xs py-1 px-2.5"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
            </div>
            <AutoGrowTextarea
              id="result-exclude"
              minRows={2}
              value={result.excludeStyles}
              onChange={(e) => onUpdateResult({ ...result, excludeStyles: e.target.value })}
            />
            <div className="pt-0.5">
              <GaugePill gauge={excludeGauge} />
            </div>
          </section>

          <EvalPanel
            llmJudge={result.llmJudge}
            judgeRunning={busyAction === 'judge'}
            applyRunning={busyAction === 'chat'}
            onRunJudge={onRunJudge}
            selectedFixIndices={selectedFixIndices}
            onToggleFix={handleToggleFix}
            onSetAllFixes={handleSetAllFixes}
            onApplySelected={(fixes) => void handleApplySelectedFixes(fixes)}
          />
        </div>
      )}

      {tab === 'chat' && (
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
          <p className="text-xs text-text-muted">
            Ask Tagline to tweak lyrics, style, or exclude styles. Context automatically includes
            the current title, lyrics, style, and exclude styles. Proposed rewrites open in a
            Before / After review sheet before updating your song.
          </p>
          <div className="space-y-2">
            <AutoGrowTextarea
              aria-label="Refinement chat message"
              minRows={2}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={
                includeReviewInChat && selectedFixItems.length > 0
                  ? 'Optional extra instructions (or leave blank to apply selected suggestions)…'
                  : 'e.g., Make more lines rhyme in Verse 2.'
              }
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canSendChat}
                onClick={handleChatSubmit}
                className="studio-btn-primary text-xs"
              >
                {busyAction === 'chat' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Send to Tagline
              </button>

              {judgeFixes.length > 0 && (
                <button
                  type="button"
                  aria-pressed={includeReviewInChat}
                  onClick={() => setIncludeReviewInChat((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    includeReviewInChat
                      ? 'border-mint/50 bg-mint/15 text-mint'
                      : 'border-line bg-ink-soft text-text-muted hover:text-text hover:border-text-muted'
                  }`}
                >
                  {includeReviewInChat ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>Include AI Review ({selectedFixItems.length} selected)</span>
                </button>
              )}
            </div>
          </div>
          {chatReply && (
            <div className="rounded-lg border border-line bg-ink p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber">Tagline Reply</span>
                <button
                  type="button"
                  onClick={() => copyField('Reply', chatReply)}
                  className="studio-btn-outline text-[11px] py-1 px-2"
                >
                  <Copy className="h-3 w-3" />
                  Copy
                </button>
              </div>
              <pre className="whitespace-pre-wrap break-words font-sans text-xs text-text leading-relaxed">
                {chatReply}
              </pre>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
