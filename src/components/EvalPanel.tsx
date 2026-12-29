import { useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Loader2, Sparkles, Wand2 } from 'lucide-react'
import { normalizeTitleSuggestions } from '@/services/fieldWand'
import { normalizeJudgeItems } from '@/services/llmJudge'
import {
  formatPastReviewVersionLabel,
  formatVersionTag,
  getReviewIdentityKey,
  resolveVersionReviews,
} from '@/services/versionHistory'
import type { LlmJudgeSummary, SongVersion } from '@/types/tagline'

export interface ReviewApplySelection {
  fixes: string[]
  styleRewrite?: string
  excludeRewrite?: string
  pickedTitle?: string
  titleSuggestions?: readonly string[]
  sourceReviewId?: string
}

interface EvalPanelProps {
  llmJudge?: LlmJudgeSummary | null
  reviewHistory?: readonly LlmJudgeSummary[]
  versions?: readonly SongVersion[]
  activeVersionId?: string | null
  activeVersionNumber?: number | null
  currentStyle?: string
  currentExclude?: string
  judgeRunning?: boolean
  applyRunning?: boolean
  onRunJudge?: () => void
  selectedFixIndices?: number[]
  onToggleFix?: (index: number) => void
  onSetAllFixes?: (selected: boolean) => void
  onApplySelected?: (selectedFixes: string[]) => void
  onApplySelection?: (selection: ReviewApplySelection) => void
}

function formatReviewTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function EvalPanel({
  llmJudge,
  reviewHistory = [],
  versions,
  activeVersionId,
  activeVersionNumber,
  currentStyle,
  currentExclude,
  judgeRunning = false,
  applyRunning = false,
  onRunJudge,
  selectedFixIndices,
  onToggleFix,
  onSetAllFixes,
  onApplySelected,
  onApplySelection,
}: EvalPanelProps) {
  const [expanded, setExpanded] = useState(true)
  const [pastOpen, setPastOpen] = useState(false)
  const [expandedPastKey, setExpandedPastKey] = useState<string | null>(null)

  const { activeReview, pastReviews } = useMemo(
    () =>
      resolveVersionReviews({
        llmJudge,
        reviewHistory,
        activeVersionId,
      }),
    [llmJudge, reviewHistory, activeVersionId],
  )

  const activeVersionTag =
    activeVersionNumber !== null && activeVersionNumber !== undefined
      ? `v${activeVersionNumber}`
      : formatVersionTag(versions, activeVersionId)

  const activeReviewVersionTag = activeReview?.reviewedVersionId
    ? formatVersionTag(versions, activeReview.reviewedVersionId) ??
      activeReview.reviewedVersionLabel ??
      activeVersionTag
    : activeVersionTag

  const activeReviewTs = activeReview
    ? formatReviewTimestamp(activeReview.reviewedAt ?? activeReview.ranAt)
    : ''

  const strengths = useMemo(
    () => normalizeJudgeItems(activeReview?.strengths),
    [activeReview?.strengths],
  )
  const fixes = useMemo(
    () => normalizeJudgeItems(activeReview?.fixes),
    [activeReview?.fixes],
  )
  const titleSuggestions = useMemo(
    () => normalizeTitleSuggestions(activeReview?.titleSuggestions, 5),
    [activeReview?.titleSuggestions],
  )

  const styleRewrite = useMemo(() => {
    const candidate = activeReview?.styleRewrite?.trim()
    if (!candidate) return undefined
    if (currentStyle !== undefined && candidate === currentStyle.trim()) return undefined
    return candidate
  }, [activeReview?.styleRewrite, currentStyle])

  const excludeRewrite = useMemo(() => {
    const candidate = activeReview?.excludeRewrite?.trim()
    if (!candidate) return undefined
    if (currentExclude !== undefined && candidate === currentExclude.trim()) return undefined
    return candidate
  }, [activeReview?.excludeRewrite, currentExclude])

  const isApplied = Boolean(activeReview?.appliedAt)
  const selectionKey = `${activeReview?.id ?? ''}:${activeReview?.reviewedAt ?? activeReview?.ranAt ?? ''}:${activeReview?.appliedAt ?? ''}:${fixes.length}:${styleRewrite ?? ''}:${excludeRewrite ?? ''}:${titleSuggestions.join('|')}`

  const [internalState, setInternalState] = useState<{
    key: string
    indices: number[]
    includeStyle: boolean
    includeExclude: boolean
    pickedTitle: string | null
  }>(() => ({
    key: selectionKey,
    indices: isApplied ? [] : fixes.map((_, i) => i),
    includeStyle: false,
    includeExclude: false,
    pickedTitle: null,
  }))

  const activeInternal =
    internalState.key === selectionKey
      ? internalState
      : {
          key: selectionKey,
          indices: isApplied ? [] : fixes.map((_, i) => i),
          includeStyle: false,
          includeExclude: false,
          pickedTitle: null,
        }

  const isControlled = selectedFixIndices !== undefined
  const activeIndices = isControlled ? selectedFixIndices : activeInternal.indices
  const activeSet = useMemo(() => new Set(activeIndices), [activeIndices])

  const selectedItems = useMemo(
    () => fixes.filter((_, i) => activeSet.has(i)),
    [fixes, activeSet],
  )

  const includeStyle = Boolean(styleRewrite) && activeInternal.includeStyle
  const includeExclude = Boolean(excludeRewrite) && activeInternal.includeExclude
  const pickedTitle =
    activeInternal.pickedTitle && titleSuggestions.includes(activeInternal.pickedTitle)
      ? activeInternal.pickedTitle
      : null

  const totalSelectedCount =
    selectedItems.length +
    (includeStyle ? 1 : 0) +
    (includeExclude ? 1 : 0) +
    (pickedTitle ? 1 : 0)

  const hasAnyActionable =
    fixes.length > 0 ||
    Boolean(styleRewrite) ||
    Boolean(excludeRewrite) ||
    titleSuggestions.length > 0

  const allFixesSelected = fixes.length > 0 && selectedItems.length === fixes.length

  const updateInternal = (
    patch: Partial<{
      indices: number[]
      includeStyle: boolean
      includeExclude: boolean
      pickedTitle: string | null
    }>,
  ) => {
    setInternalState({
      ...activeInternal,
      ...patch,
      key: selectionKey,
    })
  }

  const handleToggleFix = (index: number) => {
    if (onToggleFix) {
      onToggleFix(index)
      return
    }
    const next = activeInternal.indices.includes(index)
      ? activeInternal.indices.filter((i) => i !== index)
      : [...activeInternal.indices, index].sort((a, b) => a - b)
    updateInternal({ indices: next })
  }

  const handleSetAllFixes = (selected: boolean) => {
    if (onSetAllFixes) {
      onSetAllFixes(selected)
      return
    }
    updateInternal({ indices: selected ? fixes.map((_, i) => i) : [] })
  }

  const handleApply = () => {
    if (totalSelectedCount === 0) return
    if (onApplySelection) {
      onApplySelection({
        fixes: selectedItems,
        styleRewrite: includeStyle ? styleRewrite : undefined,
        excludeRewrite: includeExclude ? excludeRewrite : undefined,
        pickedTitle: pickedTitle ?? undefined,
        titleSuggestions: pickedTitle ? titleSuggestions : undefined,
        ...(activeReview?.id ? { sourceReviewId: activeReview.id } : {}),
      })
      return
    }
    onApplySelected?.(selectedItems)
  }

  const canRenderApply = Boolean(onApplySelection || onApplySelected)

  const pct =
    activeReview && activeReview.maxScore > 0
      ? Math.round((activeReview.score / activeReview.maxScore) * 100)
      : null

  const scoreColor =
    pct === null
      ? 'text-text-muted border-line'
      : pct >= 85
        ? 'text-mint border-mint/40'
        : pct >= 65
          ? 'text-amber border-amber/40'
          : 'text-danger border-danger/40'

  return (
    <section
      aria-label="AI Review panel"
      className="rounded-xl border border-line bg-ink-elevated p-4 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {pct !== null && (
            <span className={`rounded-md border px-2 py-0.5 text-sm font-semibold shrink-0 ${scoreColor}`}>
              {pct}%
            </span>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold text-text">AI Review</span>
              {activeReview && (activeReviewVersionTag || activeReviewTs) && (
                <span className="font-mono text-[11px] text-text-muted">
                  {[activeReviewVersionTag, activeReviewTs].filter(Boolean).join(' · ')}
                </span>
              )}
            </div>
            {!activeReview && (
              <div className="text-[11px] text-text-muted">
                Critique, Style/Exclude rewrites &amp; title ideas
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeReview && hasAnyActionable && canRenderApply && (
            <button
              type="button"
              disabled={totalSelectedCount === 0 || applyRunning || judgeRunning}
              onClick={handleApply}
              className="studio-btn-primary text-xs py-1.5"
            >
              {applyRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              Apply selected ({totalSelectedCount})
            </button>
          )}
          {onRunJudge && (activeReview || !activeVersionTag) && (
            <button
              type="button"
              disabled={judgeRunning || applyRunning}
              onClick={() => {
                setExpanded(true)
                onRunJudge()
              }}
              className={`${
                isApplied ? 'studio-btn-primary' : 'studio-btn-outline'
              } text-xs py-1.5`}
            >
              {judgeRunning ? (
                <Loader2 className={`h-3.5 w-3.5 animate-spin ${isApplied ? '' : 'text-amber'}`} />
              ) : (
                <Sparkles className={`h-3.5 w-3.5 ${isApplied ? '' : 'text-amber'}`} />
              )}
              {activeReview ? 'Re-run AI Review' : 'AI Review'}
            </button>
          )}
          {activeReview && (
            <button
              type="button"
              aria-label={expanded ? 'Collapse AI Review' : 'Expand AI Review'}
              onClick={() => setExpanded((v) => !v)}
              className="studio-btn-outline text-xs p-1.5"
            >
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {!activeReview && activeVersionTag && (
        <div className="rounded-lg border border-dashed border-line bg-ink-soft/60 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <p className="text-xs text-text-muted">
            No AI Review for <span className="font-mono font-semibold text-text">{activeVersionTag}</span> yet
          </p>
          {onRunJudge && (
            <button
              type="button"
              disabled={judgeRunning || applyRunning}
              onClick={() => {
                setExpanded(true)
                onRunJudge()
              }}
              className="studio-btn-primary text-xs py-1.5 px-3"
            >
              {judgeRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Run AI Review
            </button>
          )}
        </div>
      )}

      {activeReview && expanded && (
        <div className="rounded-lg border border-line bg-ink-soft p-3 space-y-3 text-xs">
          {isApplied && (
            <div
              role="status"
              className="rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-xs text-amber"
            >
              Applied — these notes are from before your last edit
            </div>
          )}
          <p className="text-text leading-relaxed">{activeReview.summary}</p>

          {strengths.length > 0 && (
            <div className="space-y-1">
              <div className="font-semibold text-mint">Strengths</div>
              <ul className="list-disc pl-4 space-y-1 text-mint/95 leading-relaxed">
                {strengths.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {fixes.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-amber">Suggestions</div>
                <button
                  type="button"
                  onClick={() => handleSetAllFixes(!allFixesSelected)}
                  className="text-[11px] font-medium text-text-muted hover:text-text underline underline-offset-2 cursor-pointer"
                >
                  {allFixesSelected ? 'None' : 'Select all'}
                </button>
              </div>
              <ul className="space-y-1.5">
                {fixes.map((item, idx) => {
                  const checked = activeSet.has(idx)
                  return (
                    <li key={idx}>
                      <label className="flex items-start gap-2 rounded-md border border-transparent hover:border-line/70 hover:bg-ink-elevated/60 px-1.5 py-1 transition-colors cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleFix(idx)}
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-amber rounded cursor-pointer"
                        />
                        <span className="text-amber leading-relaxed">{item}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {styleRewrite && (
            <div className="border-t border-line/70 pt-2.5 space-y-1">
              <label className="flex items-start gap-2 rounded-md border border-transparent hover:border-line/70 hover:bg-ink-elevated/60 px-1.5 py-1 transition-colors cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeStyle}
                  onChange={() => updateInternal({ includeStyle: !includeStyle })}
                  aria-label="Include Style rewrite"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-amber rounded cursor-pointer"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold text-text">Style prompt rewrite</div>
                  <p className="text-text-muted font-mono text-[11px] leading-relaxed break-words">
                    {styleRewrite}
                  </p>
                </div>
              </label>
            </div>
          )}

          {excludeRewrite && (
            <div className="border-t border-line/70 pt-2.5 space-y-1">
              <label className="flex items-start gap-2 rounded-md border border-transparent hover:border-line/70 hover:bg-ink-elevated/60 px-1.5 py-1 transition-colors cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeExclude}
                  onChange={() => updateInternal({ includeExclude: !includeExclude })}
                  aria-label="Include Exclude rewrite"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-amber rounded cursor-pointer"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold text-text">Exclude Styles tweak</div>
                  <p className="text-text-muted font-mono text-[11px] leading-relaxed break-words">
                    {excludeRewrite}
                  </p>
                </div>
              </label>
            </div>
          )}

          {titleSuggestions.length > 0 && (
            <div className="border-t border-line/70 pt-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text">Title ideas</span>
                <span className="text-[10px] text-text-muted">
                  {pickedTitle ? `Picked: ${pickedTitle}` : 'Optional — click one to include'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="AI Review title ideas">
                {titleSuggestions.map((candidate) => {
                  const active = pickedTitle === candidate
                  return (
                    <button
                      key={candidate}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        updateInternal({ pickedTitle: active ? null : candidate })
                      }
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-mint bg-mint/15 text-mint'
                          : 'border-line bg-ink-elevated text-text hover:border-amber'
                      }`}
                    >
                      {active && <Check className="h-3 w-3 shrink-0" />}
                      <span>{candidate}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {pastReviews.length > 0 && (
        <div className="border-t border-line/60 pt-2">
          <button
            type="button"
            aria-expanded={pastOpen}
            onClick={() => setPastOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs text-text-muted hover:text-text hover:bg-ink-soft/60 transition-colors cursor-pointer"
          >
            <span className="font-medium">Past reviews ({pastReviews.length})</span>
            {pastOpen ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            )}
          </button>

          {pastOpen && (
            <ul className="mt-1.5 space-y-1.5">
              {pastReviews.map((past, idx) => {
                const key = `${getReviewIdentityKey(past)}-${idx}`
                const itemOpen = expandedPastKey === key
                const ts = formatReviewTimestamp(past.reviewedAt ?? past.ranAt)
                const versionLabel = formatPastReviewVersionLabel(past, versions)
                const scoreText = `${past.score}/${past.maxScore}`
                const headerText = [scoreText, versionLabel, ts].filter(Boolean).join(' · ')
                const pastStrengths = normalizeJudgeItems(past.strengths)
                const pastFixes = normalizeJudgeItems(past.fixes)
                return (
                  <li
                    key={key}
                    className="rounded-lg border border-line/70 bg-ink-soft/50 overflow-hidden"
                  >
                    <button
                      type="button"
                      aria-expanded={itemOpen}
                      onClick={() => setExpandedPastKey(itemOpen ? null : key)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-ink-soft transition-colors cursor-pointer"
                    >
                      <span className="font-mono text-text truncate">
                        {headerText}
                      </span>
                      {itemOpen ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                      )}
                    </button>
                    {itemOpen && (
                      <div className="border-t border-line/50 px-3 py-2.5 space-y-2 text-xs">
                        <p className="text-text leading-relaxed">{past.summary}</p>
                        {pastStrengths.length > 0 && (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-mint">Strengths</div>
                            <ul className="list-disc pl-4 space-y-0.5 text-mint/90">
                              {pastStrengths.map((s, i) => (
                                <li key={i}>{s}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {pastFixes.length > 0 && (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-amber">Suggestions</div>
                            <ul className="list-disc pl-4 space-y-0.5 text-amber/90">
                              {pastFixes.map((f, i) => (
                                <li key={i}>{f}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
