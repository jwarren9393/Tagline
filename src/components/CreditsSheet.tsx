import { useEffect, useState } from 'react'
import { Loader2, RefreshCw, X } from 'lucide-react'
import { nanogptCatalogService } from '@/services/nanogptCatalogService'
import type { NanoGptCredits, NanoGptUsageWindow } from '@/types/nanogptCatalog'

interface CreditsSheetProps {
  open: boolean
  onClose: () => void
}

function UsageBar({ label, window: win }: { label: string; window: NanoGptUsageWindow }) {
  const pct = win.limit > 0 ? Math.min(100, Math.round((win.used / win.limit) * 100)) : 0
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-text-muted">{label}</span>
        <span className="font-mono text-text">
          {Math.round(win.used).toLocaleString()} / {Math.round(win.limit).toLocaleString()} ({pct}
          %)
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-ink-soft">
        <div
          className={`h-full rounded-full transition-all ${
            pct >= 90 ? 'bg-danger' : pct >= 70 ? 'bg-amber' : 'bg-mint'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

export function CreditsSheet({ open, onClose }: CreditsSheetProps) {
  const [credits, setCredits] = useState<NanoGptCredits | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const next = await nanogptCatalogService.getCredits()
      setCredits(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch credits.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    let active = true
    void (async () => {
      try {
        const next = await nanogptCatalogService.getCredits()
        if (!active) return
        setCredits(next)
        setError(null)
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not fetch credits.')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="NanoGPT Credits and Usage"
    >
      <div className="w-full max-w-md rounded-t-2xl border border-line bg-ink-elevated sm:rounded-2xl">
        <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="font-display text-xl font-semibold text-text">Credits &amp; Usage</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={loading}
              className="studio-btn-outline px-2.5 py-2"
              aria-label="Refresh credits"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="studio-btn-outline px-2.5 py-2"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="space-y-4 p-5">
          {loading && !credits ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-text-muted">
              <Loader2 className="h-4 w-4 animate-spin text-amber" />
              Checking balance &amp; subscription…
            </div>
          ) : error ? (
            <div className="rounded-xl border border-danger/50 bg-ink-soft p-3.5 text-sm text-danger">
              {error}
            </div>
          ) : credits ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-line bg-ink-soft p-3.5">
                  <p className="text-xs text-text-muted">USD Balance</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-amber">
                    {credits.usdBalance !== null ? `$${credits.usdBalance.toFixed(2)}` : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-ink-soft p-3.5">
                  <p className="text-xs text-text-muted">NANO Balance</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-mint">
                    {credits.nanoBalance !== null ? credits.nanoBalance.toFixed(4) : '—'}
                  </p>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-line bg-ink/50 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-text">Subscription</span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                      credits.subscriptionActive
                        ? 'bg-mint/15 text-mint'
                        : 'bg-ink-soft text-text-muted'
                    }`}
                  >
                    {credits.subscriptionActive
                      ? 'Active'
                      : credits.subscriptionState || 'Inactive'}
                  </span>
                </div>

                {credits.weeklyTokens && (
                  <UsageBar label="Weekly Input Tokens" window={credits.weeklyTokens} />
                )}
                {credits.dailyTokens && (
                  <UsageBar label="Daily Input Tokens" window={credits.dailyTokens} />
                )}
                {credits.dailyImages && (
                  <UsageBar label="Daily Images" window={credits.dailyImages} />
                )}
                {credits.monthlyUsage && (
                  <UsageBar label="Monthly Usage" window={credits.monthlyUsage} />
                )}
                {credits.subscriptionUnavailable && (
                  <p className="text-xs text-text-muted">
                    Subscription usage endpoint was unavailable for this key.
                  </p>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
