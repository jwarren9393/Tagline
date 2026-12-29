import { useEffect, useMemo, useState } from 'react'
import { Check, Loader2, Sparkles, X } from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
import type { PendingSongChange } from '@/components/ReviewChangesSheet'
import {
  FIELD_WAND_META,
  FieldWandService,
  type FieldWandContext,
  type WandFieldMode,
} from '@/services/fieldWand'
import type { GenerationResult } from '@/types/tagline'

interface WandButtonProps {
  label: string
  onClick: () => void
  disabled?: boolean
  className?: string
}

export function WandButton({
  label,
  onClick,
  disabled = false,
  className = '',
}: WandButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={`AI wand for ${label}`}
      title={`AI wand: ${label}`}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber/40 bg-amber/10 text-amber hover:bg-amber/20 hover:border-amber disabled:opacity-40 transition-colors cursor-pointer ${className}`}
    >
      <Sparkles className="h-3.5 w-3.5" />
    </button>
  )
}

export interface FieldWandRequest {
  field: WandFieldMode
  label: string
  currentValue: string
  context?: FieldWandContext
  /** Optional base GenerationResult (used by Session so multi-field diffs stay exact). */
  baseResult?: GenerationResult
  /** Apply callback used for non-session forms (New / Rescue / Write). */
  onApplyValue?: (nextValue: string) => void
}

interface FieldWandSheetProps {
  request: FieldWandRequest | null
  onClose: () => void
  onProposeChange: (change: PendingSongChange) => void
  service?: FieldWandService
}

export function FieldWandSheet({
  request,
  onClose,
  onProposeChange,
  service,
}: FieldWandSheetProps) {
  if (!request) return null
  const key = `${request.field}:${request.label}:${request.currentValue}`
  return (
    <FieldWandDialog
      key={key}
      request={request}
      onClose={onClose}
      onProposeChange={onProposeChange}
      service={service}
    />
  )
}

function FieldWandDialog({
  request,
  onClose,
  onProposeChange,
  service,
}: {
  request: FieldWandRequest
  onClose: () => void
  onProposeChange: (change: PendingSongChange) => void
  service?: FieldWandService
}) {
  const wandService = useMemo(() => service ?? new FieldWandService(), [service])
  const [instruction, setInstruction] = useState('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [titleChoices, setTitleChoices] = useState<string[]>([])
  const [pickedTitle, setPickedTitle] = useState<string>('')
  const [resultSummary, setResultSummary] = useState<string | null>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !running) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [running, onClose])

  const meta = FIELD_WAND_META[request.field]

  function buildPendingChange(params: {
    nextValue: string
    summary?: string
    titleSuggestions?: readonly string[]
  }): PendingSongChange {
    const baseResult: GenerationResult = request.baseResult ?? {
      title: request.field === 'title' ? request.currentValue : request.context?.title ?? '',
      lyrics: request.field === 'lyrics' ? request.currentValue : request.context?.lyrics ?? '',
      stylePrompt:
        request.field === 'style' ? request.currentValue : request.context?.stylePrompt ?? '',
      excludeStyles:
        request.field === 'exclude'
          ? request.currentValue
          : request.context?.excludeStyles ?? '',
    }

    const proposedResult: GenerationResult = { ...baseResult }
    if (request.field === 'title') proposedResult.title = params.nextValue
    if (request.field === 'lyrics') proposedResult.lyrics = params.nextValue
    if (request.field === 'style') proposedResult.stylePrompt = params.nextValue
    if (request.field === 'exclude') proposedResult.excludeStyles = params.nextValue

    const isIdea = request.field === 'idea'

    return {
      id: `wand_${request.field}_${Date.now()}`,
      label: `Wand: ${request.label}`,
      source: request.field === 'lyrics' ? 'refine' : 'edit',
      baseResult,
      proposedResult,
      titleSuggestions: params.titleSuggestions,
      ideaDiff: isIdea
        ? {
            before: request.currentValue,
            after: params.nextValue,
          }
        : undefined,
      summary: params.summary,
      onApply: request.onApplyValue
        ? (accepted) => {
            const val =
              request.field === 'title'
                ? accepted.proposedResult.title
                : request.field === 'lyrics'
                  ? accepted.proposedResult.lyrics
                  : request.field === 'style'
                    ? accepted.proposedResult.stylePrompt
                    : request.field === 'exclude'
                      ? accepted.proposedResult.excludeStyles
                      : accepted.ideaDiff?.after ?? params.nextValue
            request.onApplyValue?.(val)
          }
        : undefined,
    }
  }

  async function handleGenerate(): Promise<void> {
    if (running) return
    setRunning(true)
    setError(null)
    try {
      const out = await wandService.run({
        field: request.field,
        currentValue: request.currentValue,
        instruction,
        context: request.context,
      })

      if (request.field === 'title') {
        const suggestions = out.titleSuggestions ?? []
        if (suggestions.length === 0) {
          setError('No title suggestions returned. Try adding a short vibe hint.')
          return
        }
        setTitleChoices(suggestions)
        setPickedTitle(suggestions[0])
        setResultSummary(out.summary)
        return
      }

      const nextValue = out.proposedText ?? ''
      if (!nextValue.trim()) {
        setError(`No ${meta.label.toLowerCase()} suggestion returned. Please try again.`)
        return
      }

      const change = buildPendingChange({
        nextValue,
        summary: out.summary,
      })
      onClose()
      onProposeChange(change)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI wand failed.')
    } finally {
      setRunning(false)
    }
  }

  function handleReviewPickedTitle(): void {
    if (!pickedTitle) return
    const change = buildPendingChange({
      nextValue: pickedTitle,
      summary: resultSummary ?? undefined,
      titleSuggestions: titleChoices,
    })
    onClose()
    onProposeChange(change)
  }

  const trimmedPreview = request.currentValue.trim()

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="field-wand-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/80 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !running) onClose()
      }}
    >
      <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-line bg-ink-elevated shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-line shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber shrink-0" />
              <h2
                id="field-wand-title"
                className="font-display text-lg font-semibold text-text leading-tight"
              >
                {meta.heading}
              </h2>
            </div>
            <p className="text-xs text-text-muted mt-0.5 truncate">{request.label}</p>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            aria-label="Close AI wand"
            className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-ink-soft cursor-pointer shrink-0 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
          <p className="text-xs text-text-muted leading-relaxed">{meta.description}</p>

          {trimmedPreview && (
            <div className="rounded-lg border border-line bg-ink-soft px-3 py-2 space-y-0.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                Current
              </div>
              <p className="text-xs text-text line-clamp-3 whitespace-pre-wrap break-words font-mono">
                {trimmedPreview}
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="field-wand-instruction"
              className="block text-xs font-medium text-text"
            >
              Direction (optional)
            </label>
            <AutoGrowTextarea
              id="field-wand-instruction"
              minRows={2}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder={meta.placeholder}
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger"
            >
              {error}
            </div>
          )}

          {request.field === 'title' && titleChoices.length > 0 && (
            <div className="rounded-xl border border-line bg-ink p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-mint">
                  Pick a title ({titleChoices.length} ideas)
                </span>
              </div>
              {resultSummary && (
                <p className="text-[11px] text-text-muted leading-relaxed">{resultSummary}</p>
              )}
              <div
                role="radiogroup"
                aria-label="Generated title ideas"
                className="flex flex-wrap gap-1.5"
              >
                {titleChoices.map((title) => {
                  const selected = pickedTitle === title
                  return (
                    <button
                      key={title}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setPickedTitle(title)}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'border-mint bg-mint/15 text-mint'
                          : 'border-line bg-ink-elevated text-text hover:border-amber'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{title}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-line bg-ink-elevated shrink-0">
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            className="studio-btn-outline text-xs py-2 px-3.5"
          >
            Cancel
          </button>

          {request.field === 'title' && titleChoices.length > 0 ? (
            <>
              <button
                type="button"
                disabled={running}
                onClick={() => void handleGenerate()}
                className="studio-btn-outline text-xs py-2 px-3.5"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-amber" />
                )}
                Regenerate
              </button>
              <button
                type="button"
                disabled={!pickedTitle}
                onClick={handleReviewPickedTitle}
                className="studio-btn-primary text-xs py-2 px-4"
              >
                Review change
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={running}
              onClick={() => void handleGenerate()}
              className="studio-btn-primary text-xs py-2 px-4"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {meta.ctaLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
