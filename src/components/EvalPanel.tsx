import { useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, Sparkles } from 'lucide-react'
import type { LlmJudgeSummary } from '@/types/tagline'

interface EvalPanelProps {
  llmJudge?: LlmJudgeSummary | null
  judgeRunning?: boolean
  onRunJudge?: () => void
}

export function EvalPanel({
  llmJudge,
  judgeRunning = false,
  onRunJudge,
}: EvalPanelProps) {
  const [expanded, setExpanded] = useState(true)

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

        <div className="flex items-center gap-1.5">
          {onRunJudge && (
            <button
              type="button"
              disabled={judgeRunning}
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
        <div className="rounded-lg border border-line bg-ink-soft p-3 space-y-1.5 text-xs">
          <p className="text-text leading-relaxed">{llmJudge.summary}</p>
          {llmJudge.strengths.length > 0 && (
            <p className="text-mint">
              <strong className="font-semibold">Strengths:</strong>{' '}
              {llmJudge.strengths.join('; ')}
            </p>
          )}
          {llmJudge.fixes.length > 0 && (
            <p className="text-amber">
              <strong className="font-semibold">Suggestions:</strong>{' '}
              {llmJudge.fixes.join('; ')}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
