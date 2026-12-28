import { useMemo, useState } from 'react'
import {
  Copy,
  Download,
  Loader2,
  Redo2,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Undo2,
  Wand2,
} from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
import { DiffPanel } from '@/components/DiffPanel'
import { EvalPanel } from '@/components/EvalPanel'
import { LinesAndLocksPanel } from '@/components/LinesAndLocksPanel'
import {
  buildSunoPack,
  downloadTextFile,
  encodeSessionFile,
  safeFileBase,
} from '@/backup/exportService'
import { extractSectionTags } from '@/services/diffService'
import { promptEval } from '@/services/promptEval'
import { SunoLimits, type SunoCharGauge } from '@/services/sunoLimits'
import type {
  GenerationResult,
  GenerationSession,
  LockedLine,
  SongIdea,
  SongVersion,
} from '@/types/tagline'

interface ResultsWorkspaceProps {
  session: GenerationSession
  onUpdateResult: (
    next: GenerationResult,
    snapshot?: { label: string; source: SongVersion['source'] },
  ) => void
  onUndo: () => void
  onRedo: () => void
  canUndo: boolean
  canRedo: boolean
  onSelectVersion: (version: SongVersion) => void
  onMakeMoreSpecific: () => Promise<void>
  onRegenerateSection: (sectionTag: string) => Promise<void>
  onRunAbTest: () => Promise<void>
  onRunJudge: () => Promise<void>
  onSendChat: (message: string) => Promise<string>
  onRegeneratePrompt: (idea: SongIdea) => void
  onEditAsNewIdea: (idea: SongIdea) => void
  busyAction: string | null
}

type ResultSubTab = 'editor' | 'locks' | 'diff' | 'chat'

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

export function ResultsWorkspace({
  session,
  onUpdateResult,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onSelectVersion,
  onMakeMoreSpecific,
  onRegenerateSection,
  onRunAbTest,
  onRunJudge,
  onSendChat,
  onRegeneratePrompt,
  onEditAsNewIdea,
  busyAction,
}: ResultsWorkspaceProps) {
  const { result, idea } = session
  const versions = session.versions ?? []
  const lockedLines = result.lockedLines ?? []
  const isRescue = idea.mode === 'rescue' || Boolean(idea.rescue)

  const [tab, setTab] = useState<ResultSubTab>('editor')
  const [notice, setNotice] = useState<string | null>(null)
  const [sectionTag, setSectionTag] = useState<string>('')
  const [chatInput, setChatInput] = useState('')
  const [chatReply, setChatReply] = useState<string | null>(null)

  const evalSummary = useMemo(() => promptEval.evaluateResult(result), [result])
  const sectionTags = useMemo(() => extractSectionTags(result.lyrics), [result.lyrics])
  const activeSectionTag =
    sectionTags.includes(sectionTag) ? sectionTag : (sectionTags[0] ?? '')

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

  async function handleShareSunoPack(): Promise<void> {
    const pack = buildSunoPack(idea, result)
    const title = result.title.trim() || 'Tagline Song'
    const filename = `${safeFileBase(title)}_suno_pack.txt`

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: pack })
        showNotice('Shared Suno pack.')
        return
      } catch (err) {
        // User cancel should fail silently; other errors fall back to download/copy.
        if (err instanceof DOMException && err.name === 'AbortError') return
      }
    }

    try {
      await navigator.clipboard.writeText(pack)
      downloadTextFile(filename, pack, 'text/plain;charset=utf-8')
      showNotice('Copied & downloaded Suno pack.')
    } catch {
      downloadTextFile(filename, pack, 'text/plain;charset=utf-8')
      showNotice('Downloaded Suno pack.')
    }
  }

  function handleExportSession(): void {
    const filename = `${safeFileBase(result.title || 'session')}.tagline.json`
    downloadTextFile(filename, encodeSessionFile(session), 'application/json')
    showNotice('Exported .tagline.json session.')
  }

  function handleToggleLock(lock: LockedLine): void {
    const key = `${lock.sectionTag.trim().toLowerCase()}::${lock.text.trim()}`
    const exists = lockedLines.some(
      (l) => `${l.sectionTag.trim().toLowerCase()}::${l.text.trim()}` === key,
    )
    const nextLocks = exists
      ? lockedLines.filter(
          (l) => `${l.sectionTag.trim().toLowerCase()}::${l.text.trim()}` !== key,
        )
      : [...lockedLines, lock]
    onUpdateResult({ ...result, lockedLines: nextLocks })
  }

  async function handleChatSubmit(): Promise<void> {
    const msg = chatInput.trim()
    if (!msg || busyAction) return
    const reply = await onSendChat(msg)
    setChatReply(reply)
    setChatInput('')
  }

  const canRunAb = Boolean(result.passArtifacts?.scenes && result.passArtifacts?.arc)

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

      {/* Top bar: Title + Undo/Redo + Share/Export */}
      <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[200px] flex items-center gap-2">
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
              <select
                aria-label="Version history"
                defaultValue=""
                onChange={(e) => {
                  const found = versions.find((v) => v.id === e.target.value)
                  if (found) onSelectVersion(found)
                  e.target.value = ''
                }}
                className="studio-input py-1.5 text-xs w-auto max-w-[140px]"
              >
                <option value="">Versions ({versions.length})</option>
                {versions.map((v, i) => (
                  <option key={v.id} value={v.id}>
                    {i + 1}. {v.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Share, Export & Prompt Reuse */}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleShareSunoPack} className="studio-btn-primary text-xs py-1.5">
            <Share2 className="h-3.5 w-3.5" />
            Share Suno Pack
          </button>
          <button type="button" onClick={handleExportSession} className="studio-btn-outline text-xs py-1.5">
            <Download className="h-3.5 w-3.5" />
            Export .tagline.json
          </button>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => onRegeneratePrompt(idea)}
            className="studio-btn-outline text-xs py-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5 text-amber" />
            {isRescue ? 'Re-rescue' : 'Regenerate'}
          </button>
          <button
            type="button"
            onClick={() => onEditAsNewIdea(idea)}
            className="studio-btn-outline text-xs py-1.5"
          >
            {isRescue ? 'Edit rescue paste' : 'Edit as new idea'}
          </button>
        </div>

        {result.notes && result.notes.trim().length > 0 && (
          <p className="text-xs text-text-muted leading-relaxed border-t border-line pt-2">
            {result.notes}
          </p>
        )}
      </section>

      {/* Post-generate actions */}
      <section className="flex flex-wrap items-center gap-2">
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

        {canRunAb && (
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={onRunAbTest}
            className="studio-btn-outline text-xs py-1.5"
          >
            {busyAction === 'ab' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-mint" />
            )}
            A/B Test
          </button>
        )}
      </section>

      {/* A/B variant switcher when variants exist */}
      {result.abVariants && result.abVariants.length > 0 && (
        <section className="rounded-xl border border-line bg-ink-elevated p-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-text">A/B Variants:</span>
          {result.abVariants.map((v) => (
            <button
              key={v.label}
              type="button"
              onClick={() =>
                onUpdateResult(
                  {
                    ...result,
                    title: v.title || result.title,
                    lyrics: v.lyrics,
                    stylePrompt: v.stylePrompt || result.stylePrompt,
                    excludeStyles: v.excludeStyles || result.excludeStyles,
                  },
                  { label: `Switched to ${v.label}`, source: 'ab' },
                )
              }
              className="studio-btn-outline text-xs py-1 px-2.5"
            >
              {v.label} · {v.evalPct}%
            </button>
          ))}
        </section>
      )}

      {/* Sub-tabs */}
      <div className="flex gap-1 rounded-xl border border-line bg-ink-elevated p-1 overflow-x-auto">
        {(
          [
            { id: 'editor', label: 'Lyrics & Style' },
            { id: 'locks', label: `Lines & Locks (${lockedLines.length})` },
            { id: 'diff', label: 'Diff' },
            { id: 'chat', label: 'Refine Chat' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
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
          <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="result-lyrics" className="text-sm font-semibold text-text">
                Lyrics
              </label>
              <div className="flex items-center gap-2">
                <GaugePill gauge={lyricsGauge} />
                <button
                  type="button"
                  onClick={() => copyField('Lyrics', result.lyrics)}
                  className="studio-btn-outline text-xs py-1 px-2.5"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
            </div>
            <AutoGrowTextarea
              id="result-lyrics"
              minRows={10}
              value={result.lyrics}
              onChange={(e) => onUpdateResult({ ...result, lyrics: e.target.value })}
              className="font-mono text-xs leading-relaxed"
            />
          </section>

          <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="result-style" className="text-sm font-semibold text-text">
                Style Prompt
              </label>
              <div className="flex items-center gap-2">
                <GaugePill gauge={styleGauge} />
                <button
                  type="button"
                  onClick={() => copyField('Style', result.stylePrompt)}
                  className="studio-btn-outline text-xs py-1 px-2.5"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
            </div>
            <AutoGrowTextarea
              id="result-style"
              minRows={3}
              value={result.stylePrompt}
              onChange={(e) => onUpdateResult({ ...result, stylePrompt: e.target.value })}
            />
          </section>

          <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="result-exclude" className="text-sm font-semibold text-text">
                Exclude Styles
              </label>
              <div className="flex items-center gap-2">
                <GaugePill gauge={excludeGauge} />
                <button
                  type="button"
                  onClick={() => copyField('Exclude Styles', result.excludeStyles)}
                  className="studio-btn-outline text-xs py-1 px-2.5"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
            </div>
            <AutoGrowTextarea
              id="result-exclude"
              minRows={2}
              value={result.excludeStyles}
              onChange={(e) => onUpdateResult({ ...result, excludeStyles: e.target.value })}
            />
          </section>
        </div>
      )}

      {tab === 'locks' && (
        <section className="rounded-xl border border-line bg-ink-elevated p-4">
          <LinesAndLocksPanel
            lyrics={result.lyrics}
            lockedLines={lockedLines}
            onToggleLock={handleToggleLock}
          />
        </section>
      )}

      {tab === 'diff' && (
        <section className="rounded-xl border border-line bg-ink-elevated p-4">
          <DiffPanel
            currentLyrics={result.lyrics}
            originalRescueLyrics={idea.rescue?.lyrics}
            versions={versions}
            abVariants={result.abVariants}
            onRevertLyrics={(nextLyrics, label) =>
              onUpdateResult(
                { ...result, lyrics: nextLyrics },
                { label, source: 'revert' },
              )
            }
            onCopyNotice={showNotice}
          />
        </section>
      )}

      {tab === 'chat' && (
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
          <p className="text-xs text-text-muted">
            Ask Tagline to tweak lyrics or style. Context automatically includes current title,
            lyrics, style, exclude styles, Suno feedback notes, and locked lines.
          </p>
          <div className="space-y-2">
            <AutoGrowTextarea
              aria-label="Refinement chat message"
              minRows={2}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="e.g., Make the pre-chorus punchier and tighten line 3."
            />
            <button
              type="button"
              disabled={!chatInput.trim() || Boolean(busyAction)}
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

      <EvalPanel
        evalSummary={evalSummary}
        llmJudge={result.llmJudge}
        judgeRunning={busyAction === 'judge'}
        onRunJudge={onRunJudge}
        sunoFeedback={result.sunoFeedback ?? ''}
        onSunoFeedbackChange={(sunoFeedback) => onUpdateResult({ ...result, sunoFeedback })}
      />
    </div>
  )
}
