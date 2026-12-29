import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import {
  GLOSSARY_CATEGORIES,
  searchGlossary,
  type GlossaryCategory,
  type GlossaryEntry,
} from '@/data/musicGlossary'
import {
  GlossaryService,
  getCachedGlossaryExplanation,
  type GlossaryAiExplanation,
} from '@/services/glossaryService'

interface GlossaryButtonProps {
  onClick: () => void
  label?: string
  className?: string
}

export function GlossaryButton({
  onClick,
  label = 'Open Musical Terms Glossary',
  className = '',
}: GlossaryButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-ink-soft text-text-muted hover:text-mint hover:border-mint/60 transition-colors cursor-pointer ${className}`}
    >
      <BookOpen className="h-3.5 w-3.5" />
    </button>
  )
}

interface GlossarySheetProps {
  open: boolean
  initialQuery?: string
  onClose: () => void
  /** When provided (e.g. opened from a Style field), shows "+ Add" on every term. */
  onAddTerm?: (term: string) => void
  service?: GlossaryService
}

export function GlossarySheet({
  open,
  initialQuery = '',
  onClose,
  onAddTerm,
  service,
}: GlossarySheetProps) {
  if (!open) return null
  return (
    <GlossaryDialog
      key={initialQuery}
      initialQuery={initialQuery}
      onClose={onClose}
      onAddTerm={onAddTerm}
      service={service}
    />
  )
}

function GlossaryDialog({
  initialQuery,
  onClose,
  onAddTerm,
  service,
}: {
  initialQuery: string
  onClose: () => void
  onAddTerm?: (term: string) => void
  service?: GlossaryService
}) {
  const glossaryService = useMemo(() => service ?? new GlossaryService(), [service])
  const [query, setQuery] = useState(initialQuery)
  const [category, setCategory] = useState<GlossaryCategory | 'All'>('All')
  const [copiedTerm, setCopiedTerm] = useState<string | null>(null)
  const [addedTerm, setAddedTerm] = useState<string | null>(null)

  const [expandedExplanations, setExpandedExplanations] = useState<
    Record<string, GlossaryAiExplanation>
  >({})
  const [loadingTerm, setLoadingTerm] = useState<string | null>(null)
  const [errorByTerm, setErrorByTerm] = useState<Record<string, string>>({})

  const categoryStripRef = useRef<HTMLDivElement | null>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const updateCategoryScrollState = useCallback(() => {
    const el = categoryStripRef.current
    if (!el) {
      setCanScrollLeft(false)
      setCanScrollRight(false)
      return
    }
    const maxScrollLeft = el.scrollWidth - el.clientWidth
    setCanScrollLeft(el.scrollLeft > 1)
    setCanScrollRight(maxScrollLeft - el.scrollLeft > 1)
  }, [])

  useEffect(() => {
    const el = categoryStripRef.current
    if (!el) return

    updateCategoryScrollState()
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => updateCategoryScrollState())
        : null
    observer?.observe(el)
    window.addEventListener('resize', updateCategoryScrollState)

    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
      updateCategoryScrollState()
    }
    el.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateCategoryScrollState)
      el.removeEventListener('wheel', onWheel)
    }
  }, [updateCategoryScrollState])

  const handleScrollCategories = (delta: number) => {
    categoryStripRef.current?.scrollBy({ left: delta, behavior: 'smooth' })
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const entries = useMemo(() => searchGlossary(query, category), [query, category])
  const trimmedQuery = query.trim()

  async function handleExplain(params: {
    term: string
    category?: GlossaryCategory
    localMeaning?: string
  }): Promise<void> {
    const key = params.term.trim().toLowerCase()
    const cached = expandedExplanations[key] ?? getCachedGlossaryExplanation(params.term)
    if (cached) {
      setExpandedExplanations((prev) => ({ ...prev, [key]: cached }))
      setErrorByTerm((prev) => {
        if (!prev[key]) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
      return
    }

    setLoadingTerm(key)
    setErrorByTerm((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
    try {
      const explained = await glossaryService.explainTerm(params)
      setExpandedExplanations((prev) => ({ ...prev, [key]: explained }))
    } catch (err) {
      setErrorByTerm((prev) => ({
        ...prev,
        [key]: err instanceof Error ? err.message : 'Could not fetch AI explanation.',
      }))
    } finally {
      setLoadingTerm((curr) => (curr === key ? null : curr))
    }
  }

  function handleCopy(term: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(term)
    }
    setCopiedTerm(term)
    window.setTimeout(() => {
      setCopiedTerm((prev) => (prev === term ? null : prev))
    }, 1200)
  }

  function handleAdd(term: string): void {
    if (!onAddTerm) return
    onAddTerm(term)
    setAddedTerm(term)
    window.setTimeout(() => {
      setAddedTerm((prev) => (prev === term ? null : prev))
    }, 1200)
  }

  function renderExplanationBlock(key: string) {
    const cached = expandedExplanations[key] ?? getCachedGlossaryExplanation(key)
    const err = errorByTerm[key]
    if (err) {
      return (
        <p role="alert" className="text-[11px] text-danger mt-2">
          {err}
        </p>
      )
    }
    if (!cached) return null
    return (
      <div className="mt-2 rounded-lg border border-mint/30 bg-ink-soft p-2.5 space-y-1.5 text-xs">
        {cached.deeperExplanation && (
          <p className="text-text leading-relaxed">{cached.deeperExplanation}</p>
        )}
        {cached.examples.length > 0 && (
          <div className="space-y-0.5 pt-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-mint">
              Style examples
            </span>
            <ul className="list-disc list-inside text-[11px] text-text-muted space-y-0.5">
              {cached.examples.map((ex) => (
                <li key={ex}>{ex}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )
  }

  function renderCard(entry: GlossaryEntry) {
    const key = entry.term.toLowerCase()
    const isLoading = loadingTerm === key
    const hasExplanation = Boolean(
      expandedExplanations[key] ?? getCachedGlossaryExplanation(entry.term),
    )

    return (
      <article
        key={entry.term}
        className="rounded-xl border border-line bg-ink p-3 space-y-1.5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-semibold text-text">{entry.term}</h3>
              <span className="rounded-full border border-line bg-ink-soft px-2 py-0.5 text-[10px] text-text-muted">
                {entry.category}
              </span>
            </div>
            <p className="text-xs text-text-muted leading-relaxed mt-1">{entry.meaning}</p>
            <p className="text-[11px] text-mint mt-0.5">Vibe: {entry.vibeCue}</p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleCopy(entry.term)}
              className="studio-btn-outline text-[11px] py-1 px-2"
              aria-label={`Copy ${entry.term}`}
            >
              {copiedTerm === entry.term ? (
                <Check className="h-3 w-3 text-mint" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedTerm === entry.term ? 'Copied' : 'Copy'}</span>
            </button>
            {onAddTerm && (
              <button
                type="button"
                onClick={() => handleAdd(entry.term)}
                className="inline-flex items-center gap-1 rounded-lg border border-amber/60 bg-amber/15 px-2 py-1 text-[11px] font-medium text-amber hover:bg-amber/25 transition-colors cursor-pointer"
                aria-label={`Add ${entry.term} to Style`}
              >
                {addedTerm === entry.term ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Plus className="h-3 w-3" />
                )}
                <span>{addedTerm === entry.term ? 'Added' : 'Add'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="pt-0.5">
          <button
            type="button"
            disabled={isLoading}
            onClick={() =>
              void handleExplain({
                term: entry.term,
                category: entry.category,
                localMeaning: entry.meaning,
              })
            }
            className="inline-flex items-center gap-1 text-[11px] font-medium text-amber hover:underline cursor-pointer disabled:opacity-60"
          >
            {isLoading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            {hasExplanation ? 'Explain deeper with AI (cached)' : 'Explain deeper with AI'}
          </button>
        </div>

        {renderExplanationBlock(key)}
      </article>
    )
  }

  const zeroHitKey = trimmedQuery.toLowerCase()
  const zeroHitExplained =
    trimmedQuery.length > 0
      ? expandedExplanations[zeroHitKey] ?? getCachedGlossaryExplanation(trimmedQuery)
      : null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Musical Terms Glossary"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/80 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-xl rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-line shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <BookOpen className="h-4 w-4 text-mint shrink-0" />
              <h2 className="font-display text-lg font-semibold text-text leading-tight">
                Musical Terms Glossary
              </h2>
            </div>
            <p className="text-xs text-text-muted mt-0.5">
              Plain-English Suno vocal, groove, and production cues.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Musical Terms Glossary"
            className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-ink-soft cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-line space-y-2.5 shrink-0">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-text-muted" />
            <input
              type="search"
              aria-label="Search musical terms"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search falsetto, half-time, analog tape…"
              className="studio-input text-xs pl-9 pr-8 py-2"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="relative flex items-center gap-1">
            {(canScrollLeft || canScrollRight) && (
              <button
                type="button"
                aria-label="Scroll categories left"
                disabled={!canScrollLeft}
                onClick={() => handleScrollCategories(-180)}
                className="hidden sm:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-ink-soft text-text-muted hover:text-text hover:border-mint disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            )}

            <div className="relative flex-1 min-w-0">
              <div
                ref={categoryStripRef}
                role="group"
                aria-label="Glossary categories"
                onScroll={updateCategoryScrollState}
                className="flex gap-1.5 overflow-x-auto no-scrollbar scroll-smooth pb-0.5"
              >
                {(['All', ...GLOSSARY_CATEGORIES] as const).map((cat) => {
                  const active = category === cat
                  return (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={active}
                      onClick={(e) => {
                        setCategory(cat)
                        e.currentTarget.scrollIntoView?.({
                          behavior: 'smooth',
                          block: 'nearest',
                          inline: 'nearest',
                        })
                      }}
                      className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-mint bg-mint text-ink font-semibold'
                          : 'border-line bg-ink-soft text-text-muted hover:text-text'
                      }`}
                    >
                      {cat}
                    </button>
                  )
                })}
              </div>
              {canScrollLeft && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-ink-elevated to-transparent"
                />
              )}
              {canScrollRight && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-ink-elevated to-transparent"
                />
              )}
            </div>

            {(canScrollLeft || canScrollRight) && (
              <button
                type="button"
                aria-label="Scroll categories right"
                disabled={!canScrollRight}
                onClick={() => handleScrollCategories(180)}
                className="hidden sm:inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-ink-soft text-text-muted hover:text-text hover:border-mint disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {entries.length > 0 ? (
            entries.map((entry) => renderCard(entry))
          ) : (
            <div className="rounded-xl border border-line bg-ink p-4 text-center space-y-3">
              <p className="text-xs text-text-muted">
                No local glossary entries matched “{trimmedQuery}”.
              </p>

              {trimmedQuery && !zeroHitExplained && (
                <button
                  type="button"
                  disabled={loadingTerm === zeroHitKey}
                  onClick={() => void handleExplain({ term: trimmedQuery })}
                  className="studio-btn-primary text-xs py-2 px-3.5"
                >
                  {loadingTerm === zeroHitKey ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {`Ask AI to define "${trimmedQuery}"`}
                </button>
              )}

              {errorByTerm[zeroHitKey] && (
                <p role="alert" className="text-[11px] text-danger">
                  {errorByTerm[zeroHitKey]}
                </p>
              )}

              {zeroHitExplained && (
                <div className="text-left rounded-xl border border-mint/40 bg-ink-elevated p-3 space-y-1.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-text">
                        {zeroHitExplained.term}
                      </h3>
                      {zeroHitExplained.category && (
                        <span className="inline-block rounded-full border border-line bg-ink-soft px-2 py-0.5 text-[10px] text-text-muted mt-0.5">
                          {zeroHitExplained.category}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(zeroHitExplained.term)}
                        className="studio-btn-outline text-[11px] py-1 px-2"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </button>
                      {onAddTerm && (
                        <button
                          type="button"
                          onClick={() => handleAdd(zeroHitExplained.term)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber/60 bg-amber/15 px-2 py-1 text-[11px] font-medium text-amber hover:bg-amber/25 transition-colors cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Add</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {zeroHitExplained.meaning && (
                    <p className="text-xs text-text-muted leading-relaxed">
                      {zeroHitExplained.meaning}
                    </p>
                  )}
                  {zeroHitExplained.vibeCue && (
                    <p className="text-[11px] text-mint">Vibe: {zeroHitExplained.vibeCue}</p>
                  )}
                  {renderExplanationBlock(zeroHitKey)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
