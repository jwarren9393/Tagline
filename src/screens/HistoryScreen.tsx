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
  importSessionsIntoDb,
  parseImport,
} from '@/backup/exportService'
import { db, listSessions, upsertSession } from '@/db/taglineDb'
import type { GenerationSession, SongIdea } from '@/types/tagline'

interface HistoryScreenProps {
  onOpenSession: (session: GenerationSession) => void
  onReusePrompt: (idea: SongIdea) => void
}

type HistoryFilter = 'all' | 'pinned' | 'rescue'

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
    <div className="min-h-dvh bg-ink text-text px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/" className="studio-btn-outline text-xs py-1.5 px-2.5">
              <ArrowLeft className="h-4 w-4" />
              Studio
            </Link>
            <h1 className="font-display text-2xl font-semibold text-text">History</h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="studio-btn-outline text-xs py-1.5"
            >
              <Upload className="h-3.5 w-3.5" />
              Import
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
              className="studio-btn-outline text-xs py-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              Export All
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

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              aria-label="Search history"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, lyrics, style, ideas…"
              className="studio-input pl-9"
            />
          </div>
          <div className="flex gap-1 rounded-xl border border-line bg-ink-elevated p-1">
            {(['all', 'pinned', 'rescue'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-lg px-3 py-1 text-xs font-medium capitalize cursor-pointer ${
                  filter === f ? 'bg-amber text-ink' : 'text-text-muted hover:text-text'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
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
              return (
                <li
                  key={s.id}
                  className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenSession(s)}
                        className="text-left font-display text-base font-semibold text-text hover:text-amber transition-colors cursor-pointer"
                      >
                        {s.result.title || 'Untitled Song'}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-text-muted">
                        <span>{new Date(s.updatedAt || s.createdAt).toLocaleString()}</span>
                        {s.pinned && (
                          <span className="rounded bg-amber/15 border border-amber/40 px-1.5 py-0.5 text-amber">
                            Pinned
                          </span>
                        )}
                        {isRescue && (
                          <span className="rounded bg-mint/15 border border-mint/40 px-1.5 py-0.5 text-mint">
                            Rescue
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={s.pinned ? 'Unpin session' : 'Pin session'}
                        onClick={() => togglePin(s)}
                        className="studio-btn-outline p-1.5"
                      >
                        {s.pinned ? (
                          <PinOff className="h-3.5 w-3.5 text-amber" />
                        ) : (
                          <Pin className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label="Reuse prompt"
                        onClick={() => onReusePrompt(s.idea)}
                        className="studio-btn-outline p-1.5"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete session"
                        onClick={() => deleteSession(s.id)}
                        className="studio-btn-outline p-1.5 hover:border-danger hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-text-muted line-clamp-2">{s.idea.rawIdea}</p>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
