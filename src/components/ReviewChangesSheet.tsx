import { useMemo, useState } from 'react'
import { Check, X } from 'lucide-react'
import { computeLineDiff } from '@/services/diffService'
import type { GenerationResult, SongIdea, SongVersion } from '@/types/tagline'

export interface PendingSongChange {
  id: string
  label: string
  source: SongVersion['source']
  baseResult: GenerationResult
  proposedResult: GenerationResult
  /** Optional 3–5 title options rendered as clickable chips so user picks one before Accept. */
  titleSuggestions?: readonly string[]
  /** Optional single-field text diff for non-session fields (e.g., `New` tab Song idea). */
  ideaDiff?: {
    before: string
    after: string
  }
  proposedIdea?: SongIdea
  summary?: string
  /** Optional apply handler for edits outside the active Session (New / Rescue / Write wands). */
  onApply?: (accepted: PendingSongChange) => void
}

interface ReviewChangesSheetProps {
  change: PendingSongChange | null
  onAccept: (change: PendingSongChange) => void
  onReject: () => void
}

function FieldDiffBlock({
  label,
  before,
  after,
  grouped = false,
}: {
  label: string
  before: string
  after: string
  grouped?: boolean
}) {
  const diff = useMemo(() => computeLineDiff(before, after), [before, after])
  if (before === after) return null

  return (
    <div
      className={
        grouped
          ? 'rounded-xl border border-line bg-ink-soft/40 p-3 space-y-1.5'
          : 'space-y-1.5'
      }
    >
      <div className="text-xs font-semibold text-text-muted uppercase tracking-wide">
        {label}
      </div>
      <div className="rounded-lg border border-line bg-ink overflow-x-auto">
        <div className="font-mono text-xs divide-y divide-line/30">
          {diff.map((row, idx) => (
            <div
              key={idx}
              className={`px-3 py-1 whitespace-pre-wrap break-words ${
                row.kind === 'added'
                  ? 'bg-mint/10 text-mint'
                  : row.kind === 'removed'
                    ? 'bg-danger/10 text-danger line-through decoration-danger/60'
                    : 'text-text-muted'
              }`}
            >
              <span className="inline-block w-4 select-none opacity-70">
                {row.kind === 'added' ? '+' : row.kind === 'removed' ? '-' : ' '}
              </span>
              {row.text || ' '}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function ReviewChangesSheet({
  change,
  onAccept,
  onReject,
}: ReviewChangesSheetProps) {
  const [titleSelectionState, setTitleSelectionState] = useState<{
    changeId: string
    title: string
  } | null>(null)

  if (!change) return null

  const { baseResult, proposedResult, titleSuggestions, ideaDiff } = change
  const hasTitleSuggestions = Boolean(titleSuggestions && titleSuggestions.length > 0)
  const defaultTitle =
    hasTitleSuggestions && titleSuggestions
      ? titleSuggestions.includes(proposedResult.title)
        ? proposedResult.title
        : titleSuggestions[0]
      : proposedResult.title

  const effectiveProposedTitle =
    titleSelectionState && titleSelectionState.changeId === change.id
      ? titleSelectionState.title
      : defaultTitle

  const hasTitleChange =
    baseResult.title !== effectiveProposedTitle || hasTitleSuggestions
  const hasIdeaChange = Boolean(ideaDiff && ideaDiff.before !== ideaDiff.after)
  const hasLyricsChange = baseResult.lyrics !== proposedResult.lyrics
  const hasStyleChange = baseResult.stylePrompt !== proposedResult.stylePrompt
  const hasExcludeChange = baseResult.excludeStyles !== proposedResult.excludeStyles

  const changedFieldCount = [
    hasTitleChange,
    hasIdeaChange,
    hasLyricsChange,
    hasStyleChange,
    hasExcludeChange,
  ].filter(Boolean).length

  const isMultiField = changedFieldCount > 1

  const handleAccept = () => {
    const finalChange: PendingSongChange =
      hasTitleSuggestions
        ? {
            ...change,
            proposedResult: {
              ...proposedResult,
              title: effectiveProposedTitle,
            },
          }
        : change
    onAccept(finalChange)
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-changes-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/80 p-0 sm:p-4"
    >
      <div className="w-full max-w-2xl max-h-[88dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-line shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="review-changes-title"
                className="font-display text-lg font-semibold text-text leading-tight"
              >
                Review Changes
              </h2>
              {isMultiField && (
                <span className="rounded-full border border-mint/40 bg-mint/10 px-2 py-0.5 text-[10px] font-mono text-mint">
                  {changedFieldCount} fields
                </span>
              )}
            </div>
            <p className="text-xs text-amber mt-0.5 truncate">{change.label}</p>
            {change.summary && (
              <p className="text-xs text-text-muted mt-1 leading-relaxed">
                {change.summary}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onReject}
            aria-label="Close review sheet"
            className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-ink-soft cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable diff body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {changedFieldCount === 0 ? (
            <div className="rounded-lg border border-line bg-ink-soft px-3 py-4 text-xs text-text-muted">
              No text differences detected between the current song and the proposed draft.
            </div>
          ) : (
            <>
              {hasTitleChange && (
                <div
                  className={
                    isMultiField
                      ? 'rounded-xl border border-line bg-ink-soft/40 p-3 space-y-2'
                      : 'space-y-2'
                  }
                >
                  <div className="text-xs font-semibold text-text-muted uppercase tracking-wide">
                    Title
                  </div>

                  {hasTitleSuggestions && titleSuggestions && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-text-muted">
                        Choose a title to apply on Accept:
                      </p>
                      <div
                        role="radiogroup"
                        aria-label="Title suggestions"
                        className="flex flex-wrap gap-1.5"
                      >
                        {titleSuggestions.map((candidate) => {
                          const selected = candidate === effectiveProposedTitle
                          return (
                            <button
                              key={candidate}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() =>
                                setTitleSelectionState({
                                  changeId: change.id,
                                  title: candidate,
                                })
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                selected
                                  ? 'border-mint bg-mint/15 text-mint'
                                  : 'border-line bg-ink text-text hover:border-amber'
                              }`}
                            >
                              {selected && <Check className="h-3 w-3 shrink-0" />}
                              <span>{candidate}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {baseResult.title !== effectiveProposedTitle && (
                    <FieldDiffBlock
                      label="Title Preview"
                      before={baseResult.title}
                      after={effectiveProposedTitle}
                    />
                  )}
                </div>
              )}

              {hasIdeaChange && ideaDiff && (
                <FieldDiffBlock
                  label="Song Idea"
                  before={ideaDiff.before}
                  after={ideaDiff.after}
                  grouped={isMultiField}
                />
              )}

              {hasLyricsChange && (
                <FieldDiffBlock
                  label="Lyrics"
                  before={baseResult.lyrics}
                  after={proposedResult.lyrics}
                  grouped={isMultiField}
                />
              )}

              {hasStyleChange && (
                <FieldDiffBlock
                  label="Style Prompt"
                  before={baseResult.stylePrompt}
                  after={proposedResult.stylePrompt}
                  grouped={isMultiField}
                />
              )}

              {hasExcludeChange && (
                <FieldDiffBlock
                  label="Exclude Styles"
                  before={baseResult.excludeStyles}
                  after={proposedResult.excludeStyles}
                  grouped={isMultiField}
                />
              )}
            </>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-line bg-ink-elevated shrink-0">
          <button
            type="button"
            onClick={onReject}
            className="studio-btn-outline text-xs py-2 px-4"
          >
            <X className="h-3.5 w-3.5" />
            Reject
          </button>
          <button
            type="button"
            onClick={handleAccept}
            className="studio-btn-primary text-xs py-2 px-4"
          >
            <Check className="h-3.5 w-3.5" />
            Accept
          </button>
        </div>
      </div>
    </div>
  )
}
