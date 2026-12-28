import { CheckCircle2, Loader2, RotateCcw, Square, XCircle } from 'lucide-react'
import { findRetryPassId } from '@/services/lyricPipeline'
import type { PipelinePass } from '@/types/tagline'

interface PipelineProgressCardProps {
  passes: readonly PipelinePass[]
  running: boolean
  onCancel?: () => void
  onResume?: (passId: string) => void
}

function statusBadge(pass: PipelinePass) {
  switch (pass.status) {
    case 'done':
      return <CheckCircle2 className="h-4 w-4 text-mint shrink-0" />
    case 'running':
      return <Loader2 className="h-4 w-4 text-amber animate-spin shrink-0" />
    case 'failed':
      return <XCircle className="h-4 w-4 text-danger shrink-0" />
    case 'cancelled':
      return <Square className="h-3.5 w-3.5 text-text-muted shrink-0" />
    default:
      return <span className="h-2.5 w-2.5 rounded-full bg-line shrink-0" />
  }
}

export function PipelineProgressCard({
  passes,
  running,
  onCancel,
  onResume,
}: PipelineProgressCardProps) {
  if (passes.length === 0) return null
  const retryId = findRetryPassId(passes)
  const activePass = passes.find((p) => p.status === 'running')

  return (
    <section
      aria-label="Pipeline progress"
      className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-text">
            {running ? 'Running multi-pass pipeline…' : 'Pipeline status'}
          </h2>
          <p className="text-xs text-text-muted">
            {passes.filter((p) => p.status === 'done').length} / {passes.length} passes complete
          </p>
        </div>

        <div className="flex items-center gap-2">
          {running && onCancel && (
            <button type="button" onClick={onCancel} className="studio-btn-outline text-xs py-1.5">
              <Square className="h-3.5 w-3.5 text-danger" />
              Stop
            </button>
          )}
          {!running && retryId && onResume && (
            <button
              type="button"
              onClick={() => onResume(retryId)}
              className="studio-btn-primary text-xs py-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Resume from {passes.find((p) => p.id === retryId)?.label ?? retryId}
            </button>
          )}
        </div>
      </div>

      <ol className="space-y-2">
        {passes.map((pass) => (
          <li
            key={pass.id}
            className="rounded-lg border border-line bg-ink-soft px-3 py-2 flex flex-col gap-1"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {statusBadge(pass)}
                <span className="text-xs font-semibold text-text truncate">{pass.label}</span>
              </div>
              {pass.modelUsed && (
                <span className="rounded bg-ink px-1.5 py-0.5 text-[10px] font-mono text-text-muted truncate max-w-[160px]">
                  {pass.modelUsed}
                </span>
              )}
            </div>
            {pass.error && <p className="text-xs text-danger">{pass.error}</p>}
          </li>
        ))}
      </ol>

      {activePass && activePass.output.trim().length > 0 && (
        <div className="rounded-lg border border-line bg-ink p-3">
          <div className="text-[11px] font-medium text-amber mb-1">
            Live stream — {activePass.label}
          </div>
          <pre className="whitespace-pre-wrap break-words font-sans text-xs text-text-muted max-h-48 overflow-y-auto">
            {activePass.output}
          </pre>
        </div>
      )}
    </section>
  )
}
