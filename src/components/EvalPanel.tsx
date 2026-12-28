import { useState } from 'react'
import { Check, ChevronDown, ChevronUp, Loader2, Sparkles, X } from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
import type { EvalSummary, LlmJudgeSummary } from '@/types/tagline'

interface EvalPanelProps {
  evalSummary: EvalSummary
  llmJudge?: LlmJudgeSummary | null
  judgeRunning?: boolean
  onRunJudge?: () => void
  sunoFeedback: string
  onSunoFeedbackChange: (next: string) => void
}

export function EvalPanel({
  evalSummary,
  llmJudge,
  judgeRunning = false,
  onRunJudge,
  sunoFeedback,
  onSunoFeedbackChange,
}: EvalPanelProps) {
  const [expanded, setExpanded] = useState(false)
  const pct =
    evalSummary.maxScore === 0
      ? 0
      : Math.round((evalSummary.score / evalSummary.maxScore) * 100)
  const scoreColor =
    pct >= 85 ? 'text-mint border-mint/40' : pct >= 65 ? 'text-amber border-amber/40' : 'text-danger border-danger/40'

  return (
    <section
      aria-label="Evaluation panel"
      className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className={`rounded-md border px-2 py-0.5 text-sm font-semibold ${scoreColor}`}>
            {pct}%
          </span>
          <div>
            <div className="text-sm font-semibold text-text">PromptEval</div>
            <div className="text-xs text-text-muted">
              {evalSummary.score}/{evalSummary.maxScore} weighted points
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onRunJudge && (
            <button
              type="button"
              disabled={judgeRunning}
              onClick={onRunJudge}
              className="studio-btn-outline text-xs py-1.5"
            >
              {judgeRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-amber" />
              )}
              {llmJudge ? 'Re-run Judge' : 'LLM Judge'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="studio-btn-outline text-xs py-1.5"
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            Checks
          </button>
        </div>
      </div>

      {expanded && (
        <ul className="space-y-1.5 pt-1 border-t border-line">
          {evalSummary.checks.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-xs">
              {c.passed ? (
                <Check className="h-3.5 w-3.5 text-mint mt-0.5 shrink-0" />
              ) : (
                <X className="h-3.5 w-3.5 text-danger mt-0.5 shrink-0" />
              )}
              <div className="min-w-0">
                <span className={c.passed ? 'text-text' : 'text-danger font-medium'}>
                  {c.label}
                </span>{' '}
                <span className="text-text-muted">({c.detail})</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {llmJudge && (
        <div className="rounded-lg border border-line bg-ink-soft p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber">
              LLM Judge {llmJudge.maxScore === 0 ? 0 : Math.round((llmJudge.score / llmJudge.maxScore) * 100)}%
            </span>
            <span className="text-[11px] text-text-muted">
              {llmJudge.score}/{llmJudge.maxScore}
            </span>
          </div>
          <p className="text-text leading-relaxed">{llmJudge.summary}</p>
          {llmJudge.strengths.length > 0 && (
            <p className="text-mint">
              <strong className="font-semibold">Strengths:</strong> {llmJudge.strengths.join('; ')}
            </p>
          )}
          {llmJudge.fixes.length > 0 && (
            <p className="text-amber">
              <strong className="font-semibold">Fixes:</strong> {llmJudge.fixes.join('; ')}
            </p>
          )}
        </div>
      )}

      <div className="pt-1 border-t border-line space-y-1.5">
        <label htmlFor="suno-feedback" className="block text-xs font-medium text-text-muted">
          Suno feedback notes (included when refining via chat)
        </label>
        <AutoGrowTextarea
          id="suno-feedback"
          minRows={2}
          value={sunoFeedback}
          onChange={(e) => onSunoFeedbackChange(e.target.value)}
          placeholder="e.g., Verse 2 rushed on the beat; chorus sounded flat."
        />
      </div>
    </section>
  )
}
