import { useEffect, useMemo, useState } from 'react'
import { Loader2, RefreshCw, Search, Star, X } from 'lucide-react'
import { UptimeBadge } from '@/components/UptimeBadge'
import { nanogptCatalogService } from '@/services/nanogptCatalogService'
import {
  NanoGptCatalogFilters,
  isRuntimeStatsEmpty,
  type NanoGptModelInfo,
  type NanoGptModelRuntimeStats,
} from '@/types/nanogptCatalog'

interface BrowseModelsSheetProps {
  open: boolean
  title: string
  selectedModel: string
  favoriteModels: string[]
  baseUrl: string
  onClose: () => void
  onSelect: (modelId: string) => void
  onToggleFavorite: (modelId: string) => void
}

const CONTEXT_OPTIONS = [
  { label: 'Any ctx', min: 0 },
  { label: '32k+', min: 32_000 },
  { label: '128k+', min: 128_000 },
  { label: '200k+', min: 200_000 },
]

export function BrowseModelsSheet({
  open,
  title,
  selectedModel,
  favoriteModels,
  baseUrl,
  onClose,
  onSelect,
  onToggleFavorite,
}: BrowseModelsSheetProps) {
  const [models, setModels] = useState<NanoGptModelInfo[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState('all')
  const [category, setCategory] = useState('all')
  const [minContext, setMinContext] = useState(0)
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [runtimeStats, setRuntimeStats] = useState<Record<string, NanoGptModelRuntimeStats>>({})

  const favSet = useMemo(() => new Set(favoriteModels), [favoriteModels])

  const loadModels = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const list = await nanogptCatalogService.listModels(baseUrl)
      setModels(list)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load models.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    let active = true
    void (async () => {
      try {
        const list = await nanogptCatalogService.listModels(baseUrl)
        if (!active) return
        setModels(list)
        setError(null)
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Failed to load models.')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [open, baseUrl])

  const providers = useMemo(() => {
    const unique = Array.from(new Set(models.map((m) => m.ownedBy)))
    return unique.sort((a, b) => NanoGptCatalogFilters.compareProviders(a, b))
  }, [models])

  const categories = useMemo(() => {
    return Array.from(new Set(models.map((m) => m.category))).sort()
  }, [models])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return models
      .filter((m) => {
        if (favoritesOnly && !favSet.has(m.id)) return false
        if (provider !== 'all' && m.ownedBy !== provider) return false
        if (category !== 'all' && m.category !== category) return false
        if (minContext > 0 && (m.contextLength ?? 0) < minContext) return false
        if (q.length > 0) {
          const hay = `${m.id} ${m.name} ${m.ownedBy} ${m.description}`.toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })
      .sort((a, b) => {
        const aFav = favSet.has(a.id) ? 0 : 1
        const bFav = favSet.has(b.id) ? 0 : 1
        if (aFav !== bFav) return aFav - bFav
        const byOwner = NanoGptCatalogFilters.compareProviders(a.ownedBy, b.ownedBy)
        if (byOwner !== 0) return byOwner
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      })
  }, [models, query, provider, category, minContext, favoritesOnly, favSet])

  const loadStats = async (modelId: string): Promise<void> => {
    const stats = await nanogptCatalogService.fetchRuntimeStats(modelId)
    setRuntimeStats((prev) => ({ ...prev, [modelId]: stats }))
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex max-h-[90dvh] w-full max-w-3xl flex-col rounded-t-2xl border border-line bg-ink-elevated sm:rounded-2xl">
        <header className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-text">{title}</h2>
            <p className="text-xs text-text-muted">
              {models.length > 0
                ? `${filtered.length} of ${models.length} models`
                : 'Live NanoGPT catalog'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadModels()}
              disabled={loading}
              className="studio-btn-outline px-2.5 py-2"
              aria-label="Refresh models"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="studio-btn-outline px-2.5 py-2"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="space-y-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search model id, name, or provider…"
              className="studio-input pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              aria-label="Filter by provider"
              className="studio-input w-auto py-1.5 text-xs"
            >
              <option value="all">All providers</option>
              {providers.map((p) => (
                <option key={p} value={p}>
                  {NanoGptCatalogFilters.formatProviderLabel(p)}
                </option>
              ))}
            </select>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Filter by category"
              className="studio-input w-auto py-1.5 text-xs"
            >
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={minContext}
              onChange={(e) => setMinContext(Number(e.target.value))}
              aria-label="Filter by context length"
              className="studio-input w-auto py-1.5 text-xs"
            >
              {CONTEXT_OPTIONS.map((opt) => (
                <option key={opt.min} value={opt.min}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setFavoritesOnly((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                favoritesOnly
                  ? 'border-amber bg-amber-dim/30 text-amber'
                  : 'border-line bg-ink-soft text-text-muted hover:text-text'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-amber' : ''}`} />
              Favorites
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {loading && models.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-text-muted">
              <Loader2 className="h-4 w-4 animate-spin text-amber" />
              Loading live catalog…
            </div>
          ) : error ? (
            <div className="rounded-xl border border-danger/50 bg-ink-soft p-4 text-sm text-danger">
              {error}
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-text-muted">
              No models match your filters.
            </p>
          ) : (
            <ul className="space-y-2">
              {filtered.map((m) => {
                const isSelected = m.id === selectedModel
                const isFav = favSet.has(m.id)
                const stats = runtimeStats[m.id] ?? nanogptCatalogService.cachedRuntimeStats(m.id)
                const hasStats = !isRuntimeStatsEmpty(stats)

                return (
                  <li
                    key={m.id}
                    className={`rounded-xl border p-3 transition ${
                      isSelected
                        ? 'border-amber bg-ink-soft'
                        : 'border-line bg-ink/50 hover:border-text-muted/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold text-text">{m.name}</span>
                          <span className="rounded bg-ink-soft px-1.5 py-0.5 text-[11px] text-text-muted">
                            {NanoGptCatalogFilters.formatProviderLabel(m.ownedBy)}
                          </span>
                          <span className="rounded bg-ink-soft px-1.5 py-0.5 text-[11px] text-mint">
                            {NanoGptCatalogFilters.formatContextLength(m.contextLength)}
                          </span>
                          {m.supportsReasoning && (
                            <span className="rounded bg-amber-dim/25 px-1.5 py-0.5 text-[11px] text-amber">
                              Reasoning
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-xs text-text-muted">{m.id}</p>
                        {hasStats && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                            {stats.tokensPerSecond !== null && (
                              <span>{Math.round(stats.tokensPerSecond)} tok/s</span>
                            )}
                            {stats.tokensPerSecond !== null && stats.ttftMs !== null && (
                              <span aria-hidden="true">·</span>
                            )}
                            {stats.ttftMs !== null && (
                              <span>TTFT {Math.round(stats.ttftMs)}ms</span>
                            )}
                            <UptimeBadge uptimePercent={stats.uptimePercent} />
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void loadStats(m.id)}
                          className="rounded-lg border border-line px-2 py-1 text-[11px] text-text-muted hover:text-text"
                        >
                          Stats
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(m.id)}
                          aria-label={isFav ? `Unfavorite ${m.name}` : `Favorite ${m.name}`}
                          className="rounded-lg border border-line p-1.5 text-text-muted hover:text-amber"
                        >
                          <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-amber text-amber' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSelect(m.id)
                            onClose()
                          }}
                          className={
                            isSelected
                              ? 'rounded-lg bg-amber px-2.5 py-1 text-xs font-semibold text-ink'
                              : 'studio-btn-outline px-2.5 py-1 text-xs'
                          }
                        >
                          {isSelected ? 'Selected' : 'Use'}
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
    </div>
  )
}
