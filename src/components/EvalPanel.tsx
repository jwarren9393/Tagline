import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, Sparkles, Wand2 } from 'lucide-react'
import { normalizeJudgeItems } from '@/services/llmJudge'
import type { LlmJudgeSummary } from '@/types/tagline'

interface EvalPanelProps {
  llmJudge?: LlmJudgeSummary | null
  judgeRunning?: boolean
  applyRunning?: boolean
  onRunJudge?: () => void
  selectedFixIndices?: number[]
  onToggleFix?: (index: number) => void
  onSetAllFixes?: (selected: boolean) => void
  onApplySelected?: (selectedFixes: string[]) => void
}

export function EvalPanel({
  llmJudge,
  judgeRunning = false,
  applyRunning = false,
  onRunJudge,
  selectedFixIndices,
  onToggleFix,
  onSetAllFixes,
  onApplySelected,
}: EvalPanelProps) {
  const [expanded, setExpanded] = useState(true)

  const strengths = useMemo(
    () => normalizeJudgeItems(llmJudge?.strengths),
    [llmJudge?.strengths],
  )
  const fixes = useMemo(
    () => normalizeJudgeItems(llmJudge?.fixes),
    [llmJudge?.fixes],
  )

  const selectionKey = `${llmJudge?.ranAt ?? ''}:${fixes.length}`
  const [internalState, setInternalState] = useState<{
    key: string
    indices: number[]
  }>(() => ({ key: selectionKey, indices: fixes.map((_, i) => i) }))

  const internalSelected = useMemo(
    () => (internalState.key === selectionKey ? internalState.indices : fixes.map((_, i) => i)),
    [internalState, selectionKey, fixes],
  )

  const isControlled = selectedFixIndices !== undefined
  const activeIndices = isControlled ? selectedFixIndices : internalSelected
  const activeSet = useMemo(() => new Set(activeIndices), [activeIndices])

  const selectedItems = useMemo(
    () => fixes.filter((_, i) => activeSet.has(i)),
    [fixes, activeSet],
  )
  const selectedCount = selectedItems.length
  const allSelected = fixes.length > 0 && selectedCount === fixes.length

  const handleToggle = (index: number) => {
    if (onToggleFix) {
      onToggleFix(index)
      return
    }
    const base = internalState.key === selectionKey ? internalState.indices : fixes.map((_, i) => i)
    const next = base.includes(index)
      ? base.filter((i) => i !== index)
      : [...base, index].sort((a, b) => a - b)
    setInternalState({ key: selectionKey, indices: next })
  }

  const handleSetAll = (selected: boolean) => {
    if (onSetAllFixes) {
      onSetAllFixes(selected)
      return
    }
    setInternalState({ key: selectionKey, indices: selected ? fixes.map((_, i) => i) : [] })
  }

  const pct =
    llmJudge && llmJudge.maxScore > 0
      ? Math.round((llmJudge.score / llmJudge.maxScore) * 100)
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
            <span className={`rounded-md border px-2 py-0.5 text-sm font-semibold ${scoreColor}`}>
              {pct}%
            </span>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-text">AI Review</div>
            <div className="text-[11px] text-text-muted">
              Rhyme feel, clichés, hook strength &amp; rewrite tips
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {fixes.length > 0 && onApplySelected && (
            <button
              type="button"
              disabled={selectedCount === 0 || applyRunning || judgeRunning}
              onClick={() => onApplySelected(selectedItems)}
              className="studio-btn-primary text-xs py-1.5"
            >
              {applyRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5" />
              )}
              Apply selected ({selectedCount})
            </button>
          )}
          {onRunJudge && (
            <button
              type="button"
              disabled={judgeRunning || applyRunning}
              onClick={() => {
                setExpanded(true)
                onRunJudge()
              }}
              className="studio-btn-outline text-xs py-1.5"
            >
              {judgeRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-amber" />
              )}
              {llmJudge ? 'Re-run AI Review' : 'AI Review'}
            </button>
          )}
          {llmJudge && (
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

      {llmJudge && expanded && (
        <div className="rounded-lg border border-line bg-ink-soft p-3 space-y-3 text-xs">
          <p className="text-text leading-relaxed">{llmJudge.summary}</p>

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
                  onClick={() => handleSetAll(!allSelected)}
                  className="text-[11px] font-medium text-text-muted hover:text-text underline underline-offset-2 cursor-pointer"
                >
                  {allSelected ? 'None' : 'Select all'}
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
                          onChange={() => handleToggle(idx)}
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
        </div>
      )}
    </section>
  )
}
