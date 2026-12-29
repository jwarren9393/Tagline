import { useEffect, useState } from 'react'
import { ShieldCheck, X } from 'lucide-react'
import { db } from '@/db/taglineDb'

const DISMISS_KEY = 'tagline_storage_nudge_dismissed'

export interface StorageNudgeProps {
  /** Override item count for testing; otherwise counts sessions + drafts + memos in Dexie. */
  initialHasData?: boolean
}

export function StorageNudge({ initialHasData }: StorageNudgeProps) {
  const [show, setShow] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return
    }
    try {
      if (localStorage.getItem(DISMISS_KEY) === '1') return
    } catch {
      // ignore storage access issues
    }

    void (async () => {
      let alreadyPersisted = false
      if (typeof navigator.storage.persisted === 'function') {
        try {
          alreadyPersisted = await navigator.storage.persisted()
        } catch {
          alreadyPersisted = false
        }
      }
      if (!active || alreadyPersisted) return

      let hasData = initialHasData
      if (hasData === undefined) {
        const [sessions, drafts, memos] = await Promise.all([
          db.sessions.count(),
          db.drafts.count(),
          db.voiceMemos.count(),
        ])
        hasData = sessions + drafts + memos > 0
      }

      if (active && hasData) {
        setShow(true)
      }
    })()

    return () => {
      active = false
    }
  }, [initialHasData])

  if (!show) return null

  const handleDismiss = () => {
    setShow(false)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // ignore
    }
  }

  const handleEnable = async () => {
    if (!navigator.storage?.persist) return
    const granted = await navigator.storage.persist()
    if (granted) {
      setStatus('Persistent storage enabled.')
      window.setTimeout(() => setShow(false), 1200)
    } else {
      setStatus('Browser kept storage as best-effort. Export backups periodically.')
    }
  }

  return (
    <aside
      aria-label="Storage protection"
      className="rounded-xl border border-mint/40 bg-mint/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <ShieldCheck className="h-4 w-4 text-mint shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-text">Protect your local library</p>
          <p className="text-[11px] text-text-muted">
            {status ??
              'Ask this browser to keep your drafts, sessions, and voice memos protected from automatic cleanup.'}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {!status && (
          <button
            type="button"
            onClick={() => void handleEnable()}
            className="studio-btn-outline border-mint/50 text-mint text-xs py-1.5 px-2.5"
          >
            Keep safe
          </button>
        )}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss storage tip"
          className="text-text-muted hover:text-text p-1 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </aside>
  )
}
