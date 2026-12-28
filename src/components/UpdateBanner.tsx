import { RefreshCw } from 'lucide-react'

export interface UpdateBannerProps {
  visible: boolean
  suppressed?: boolean
  onRestart: () => void
  onDismiss?: () => void
}

/**
 * Prompt-mode PWA update banner offering explicit "Restart now" confirmation.
 * Stays hidden/unobtrusive while recording or generating so active work is never interrupted.
 */
export function UpdateBanner({
  visible,
  suppressed = false,
  onRestart,
  onDismiss,
}: UpdateBannerProps) {
  if (!visible || suppressed) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-lg rounded-xl border border-amber/50 bg-ink-elevated px-4 py-3 shadow-xl flex flex-wrap items-center justify-between gap-3"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-text">Update ready</p>
        <p className="text-[11px] text-text-muted">
          Restart to load the latest version of Tagline.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="studio-btn-outline text-xs py-1.5 px-2.5"
          >
            Later
          </button>
        )}
        <button
          type="button"
          onClick={onRestart}
          className="studio-btn-primary text-xs py-1.5 px-3"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Restart now
        </button>
      </div>
    </div>
  )
}
