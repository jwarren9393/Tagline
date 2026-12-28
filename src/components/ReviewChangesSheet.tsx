import { useMemo } from 'react'
import { Check, X } from 'lucide-react'
import { computeLineDiff } from '@/services/diffService'
import type { GenerationResult, SongIdea, SongVersion } from '@/types/tagline'

export interface PendingSongChange {
  id: string
  label: string
  source: SongVersion['source']
  baseResult: GenerationResult
  proposedResult: GenerationResult
  proposedIdea?: SongIdea
  summary?: string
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
}: {
  label: string
  before: string
  after: string
}) {
  const diff = useMemo(() => computeLineDiff(before, after), [before, after])
  const changed = before !== after
  if (!changed) return null

  return (
    <div className="space-y-1.5">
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
  if (!change) return null

  const { baseResult, proposedResult } = change
  const hasTitleChange = baseResult.title !== proposedResult.title
  const hasLyricsChange = baseResult.lyrics !== proposedResult.lyrics
  const hasStyleChange = baseResult.stylePrompt !== proposedResult.stylePrompt
  const hasExcludeChange = baseResult.excludeStyles !== proposedResult.excludeStyles
  const hasAnyChange =
    hasTitleChange || hasLyricsChange || hasStyleChange || hasExcludeChange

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
            <h2
              id="review-changes-title"
              className="font-display text-lg font-semibold text-text leading-tight"
            >
              Review Changes
            </h2>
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
          {!hasAnyChange ? (
            <div className="rounded-lg border border-line bg-ink-soft px-3 py-4 text-xs text-text-muted">
              No text differences detected between the current song and the proposed draft.
            </div>
          ) : (
            <>
              {hasTitleChange && (
                <FieldDiffBlock
                  label="Title"
                  before={baseResult.title}
                  after={proposedResult.title}
                />
              )}
              {hasLyricsChange && (
                <FieldDiffBlock
                  label="Lyrics"
                  before={baseResult.lyrics}
                  after={proposedResult.lyrics}
                />
              )}
              {hasStyleChange && (
                <FieldDiffBlock
                  label="Style Prompt"
                  before={baseResult.stylePrompt}
                  after={proposedResult.stylePrompt}
                />
              )}
              {hasExcludeChange && (
                <FieldDiffBlock
                  label="Exclude Styles"
                  before={baseResult.excludeStyles}
                  after={proposedResult.excludeStyles}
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
            onClick={() => onAccept(change)}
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
