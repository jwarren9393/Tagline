import { useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Download,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { Link } from 'react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  downloadTextFile,
  encodeHistoryFile,
  encodeSessionFile,
  importSessionsIntoDb,
  parseImport,
  safeFileBase,
} from '@/backup/exportService'
import { db, listSessions, upsertSession } from '@/db/taglineDb'
import { promptEval } from '@/services/promptEval'
import type { GenerationSession, SongIdea } from '@/types/tagline'

interface HistoryScreenProps {
  onOpenSession: (session: GenerationSession) => void
  onReusePrompt: (idea: SongIdea) => void
}

type HistoryFilter = 'all' | 'rescue' | 'pinned'

export function formatHistoryTimestamp(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) {
    return `Today · ${time}`
  }
  const sameYear = date.getFullYear() === now.getFullYear()
  const dayLabel = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
  return `${dayLabel} · ${time}`
}

export function getShortModelName(modelId?: string): string {
  const trimmed = (modelId ?? '').trim()
  if (!trimmed) return ''
  return trimmed.split('/').pop() || trimmed
}

export function getLyricPreview(session: GenerationSession): string {
  const rawLyrics = session.result.lyrics ?? ''
  const lines = rawLyrics
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^\[[^\]]+\]$/.test(line))
  if (lines.length > 0) {
    return lines.slice(0, 2).join(' / ')
  }
  return session.idea.rawIdea || session.result.stylePrompt || ''
}

function getEffectiveSessionBpm(session: GenerationSession): number | null {
  const candidates = [
    session.idea.targetBpm,
    session.idea.rescue?.targetBpm,
    session.idea.inspiration?.borrow?.tempoBpm !== false
      ? session.idea.inspiration?.audioProfile?.bpm
      : null,
  ]
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return Math.round(val)
    }
  }
  return null
}

function getSessionModeLabel(session: GenerationSession, isRescue: boolean): string {
  if (session.idea.isDirectPaste) return 'paste'
  if (isRescue) return 'rescue'
  return 'generate'
}

export function HistoryScreen({ onOpenSession, onReusePrompt }: HistoryScreenProps) {
  const sessions = useLiveQuery(() => listSessions(), [], [] as GenerationSession[])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<HistoryFilter>('all')
  const [notice, setNotice] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return sessions.filter((s) => {
      const isRescue = s.idea.mode === 'rescue' || s.tags?.includes('rescue') || Boolean(s.idea.rescue)
      if (filter === 'pinned' && !s.pinned) return false
      if (filter === 'rescue' && !isRescue) return false
      if (!q) return true
      const hay = [
        s.result.title,
        s.result.lyrics,
        s.result.stylePrompt,
        s.idea.rawIdea,
        s.draftingModel ?? s.result.draftingModel ?? '',
        ...(s.tags ?? []),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [sessions, query, filter])

  async function togglePin(session: GenerationSession): Promise<void> {
    await upsertSession({
      ...session,
      pinned: !session.pinned,
      updatedAt: new Date().toISOString(),
    })
  }

  async function deleteSession(id: string): Promise<void> {
    await db.sessions.delete(id)
    setNotice('Deleted session.')
  }

  function handleExportSession(session: GenerationSession): void {
    const filename = `${safeFileBase(session.result.title || 'session')}.tagline.json`
    downloadTextFile(filename, encodeSessionFile(session), 'application/json')
    setNotice(`Exported ${filename}.`)
  }

  function handleExportAll(): void {
    downloadTextFile(
      'tagline-history.tagline.json',
      encodeHistoryFile(sessions),
      'application/json',
    )
    setNotice(`Exported ${sessions.length} session(s).`)
  }

  async function handleImportFile(file: File | undefined): Promise<void> {
    if (!file) return
    try {
      const raw = await file.text()
      const parsed = parseImport(raw)
      const { sessionsImported } = await importSessionsIntoDb(parsed)
      setNotice(`Imported ${sessionsImported} session(s).`)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to import file.')
    }
  }

  return (
    <div className="min-h-dvh bg-ink text-text px-4 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-2xl space-y-3.5">
        {/* Compact single-row header */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Link
              to="/"
              aria-label="Back to studio"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <h1 className="font-display text-2xl font-semibold text-text leading-none">
              History
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Import history"
              title="Import"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text cursor-pointer"
            >
              <Upload className="h-4 w-4" />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.tagline.json,application/json"
              className="hidden"
              onChange={(e) => {
                void handleImportFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <button
              type="button"
              disabled={sessions.length === 0}
              onClick={handleExportAll}
              aria-label="Export all history"
              title="Export"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-4 w-4" />
            </button>
          </div>
        </header>

        {notice && (
          <div
            role="status"
            className="rounded-lg border border-mint/40 bg-mint/10 px-3 py-2 text-xs text-mint"
          >
            {notice}
          </div>
        )}

        {/* Rounded search bar */}
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none h-4 w-4 text-text-muted absolute left-3.5 top-1/2 -translate-y-1/2"
          />
          <input
            aria-label="Search history"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search prompts, lyrics, tags..."
            className="studio-input rounded-full pl-10 py-2 text-xs"
          />
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'rescue', label: 'rescue' },
              { id: 'pinned', label: 'pinned' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                filter === f.id
                  ? 'border-amber bg-amber text-ink font-semibold'
                  : 'border-line bg-ink-elevated text-text-muted hover:text-text'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-line bg-ink-elevated p-6 text-center text-sm text-text-muted">
            No matching sessions yet.
          </div>
        ) : (
          <ul className="space-y-2.5">
            {filtered.map((s) => {
              const isRescue =
                s.idea.mode === 'rescue' || s.tags?.includes('rescue') || Boolean(s.idea.rescue)
              const evalSummary = s.evalSummary ?? promptEval.evaluateResult(s.result)
              const pct =
                evalSummary.maxScore === 0
                  ? 0
                  : Math.round((evalSummary.score / evalSummary.maxScore) * 100)
              const evalTone =
                pct >= 85
                  ? 'border-mint/40 bg-mint/10 text-mint'
                  : pct >= 65
                    ? 'border-amber/40 bg-amber/10 text-amber'
                    : 'border-danger/40 bg-danger/10 text-danger'
              const tags = (s.tags ?? []).filter((t) => !(isRescue && t === 'rescue'))
              const rawModelId = s.draftingModel ?? s.result.draftingModel ?? ''
              const modelShort = getShortModelName(rawModelId)
              const modeLabel = getSessionModeLabel(s, isRescue)
              const bpm = getEffectiveSessionBpm(s)
              const versionCount = s.versions?.length ?? 0
              const previewText = getLyricPreview(s)
              const timestamp = formatHistoryTimestamp(s.updatedAt || s.createdAt)
              const reviewJudge = s.result.llmJudge ?? s.reviewHistory?.[0] ?? null
              const reviewScore =
                reviewJudge && reviewJudge.maxScore > 0
                  ? Math.round((reviewJudge.score / reviewJudge.maxScore) * 100)
                  : null

              return (
                <li
                  key={s.id}
                  className="rounded-xl border border-line bg-ink-elevated p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenSession(s)}
                        className="text-left font-display text-base font-semibold text-text hover:text-amber transition-colors cursor-pointer truncate block max-w-full"
                      >
                        {s.result.title || 'Untitled Song'}
                      </button>
                      <p className="text-xs text-text-muted line-clamp-2 mt-0.5">
                        {previewText}
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        title="Local Suno-readiness score"
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-mono font-semibold whitespace-nowrap ${evalTone}`}
                      >
                        Ready {pct}%
                      </span>
                      {reviewScore !== null && (
                        <span
                          title="AI Review score"
                          className="rounded-full border border-line bg-ink-soft px-2 py-0.5 text-[10px] font-mono text-text-muted whitespace-nowrap"
                        >
                          Review {reviewScore}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-line/50">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-text-muted min-w-0">
                      {timestamp && <span className="whitespace-nowrap">{timestamp}</span>}
                      {s.pinned && (
                        <span className="rounded-full bg-amber/15 border border-amber/40 px-1.5 py-0.5 text-amber">
                          pinned
                        </span>
                      )}
                      <span
                        className={
                          modeLabel === 'rescue'
                            ? 'rounded-full bg-mint/10 border border-mint/30 px-1.5 py-0.5 text-mint'
                            : 'rounded-full bg-ink-soft border border-line px-1.5 py-0.5 text-text-muted'
                        }
                      >
                        {modeLabel}
                      </span>
                      {modelShort && (
                        <span
                          title={rawModelId}
                          className="rounded-full bg-ink-soft border border-line px-1.5 py-0.5 font-mono text-text-muted max-w-[160px] truncate"
                        >
                          {modelShort}
                        </span>
                      )}
                      {bpm !== null && (
                        <span className="rounded-full bg-ink-soft border border-line px-1.5 py-0.5 font-mono text-text-muted whitespace-nowrap">
                          {bpm} BPM
                        </span>
                      )}
                      {versionCount > 1 && (
                        <span className="rounded-full bg-ink-soft border border-line px-1.5 py-0.5 font-mono text-text-muted whitespace-nowrap">
                          v{versionCount}
                        </span>
                      )}
                      {tags.map((t) => (
                        <span
                          key={t}
                          className="rounded-full bg-ink-soft border border-line px-1.5 py-0.5 text-text-muted"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {modeLabel === 'generate' ? (
                        <button
                          type="button"
                          aria-label="Load seed in New"
                          title="Load seed in New"
                          onClick={() => onReusePrompt(s.idea)}
                          className="inline-flex h-7 items-center gap-1 rounded-full border border-line px-2 text-[10px] font-medium text-text-muted hover:text-amber hover:border-amber cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className="h-3 w-3 shrink-0" />
                          <span>Load seed</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label="Reuse prompt"
                          title="Reuse prompt"
                          onClick={() => onReusePrompt(s.idea)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-line text-text-muted hover:text-amber hover:border-amber cursor-pointer"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Export session"
                        title="Export session"
                        onClick={() => handleExportSession(s)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-line text-text-muted hover:text-text cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={s.pinned ? 'Unpin session' : 'Pin session'}
                        title={s.pinned ? 'Unpin session' : 'Pin session'}
                        onClick={() => void togglePin(s)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-line text-text-muted hover:text-amber cursor-pointer"
                      >
                        {s.pinned ? (
                          <PinOff className="h-3.5 w-3.5 text-amber" />
                        ) : (
                          <Pin className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label="Delete session"
                        title="Delete session"
                        onClick={() => void deleteSession(s.id)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-line text-text-muted hover:border-danger hover:text-danger cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
