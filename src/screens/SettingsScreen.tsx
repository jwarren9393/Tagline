import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router'
import {
  ArrowLeft,
  ChevronRight,
  Cpu,
  Download,
  HardDrive,
  RefreshCw,
  Smartphone,
  Upload,
} from 'lucide-react'
import {
  buildUniversalBackupFromDb,
  downloadTextFile,
  importUniversalBackupIntoDb,
  parseUniversalBackup,
} from '@/backup/exportService'
import { checkForAppUpdate, subscribePwaUpdateReady } from '@/components/PwaUpdateHost'
import { MAX_SESSIONS, db, getApiKey, getSettings } from '@/db/taglineDb'
import { promptInstall, subscribeInstallPrompt } from '@/services/installPrompt'
import { DEFAULT_APP_SETTINGS, type AppSettings } from '@/types/tagline'

interface DbStats {
  sessions: number
  vibes: number
  drafts: number
  voiceMemos: number
}

export function SettingsScreen() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS)
  const [hasSavedKey, setHasSavedKey] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [stats, setStats] = useState<DbStats>({ sessions: 0, vibes: 0, drafts: 0, voiceMemos: 0 })
  const [canInstall, setCanInstall] = useState(false)
  const [updateCheckState, setUpdateCheckState] = useState<
    'idle' | 'checking' | 'up-to-date' | 'update-ready' | 'unavailable'
  >('idle')
  const [isStandalone] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)').matches
      : false,
  )
  const fileInputRef = useRef<HTMLInputElement>(null)

  const refreshStats = async (): Promise<void> => {
    const [sessions, vibes, drafts, voiceMemos] = await Promise.all([
      db.sessions.count(),
      db.vibeVault.count(),
      db.drafts.count(),
      db.voiceMemos.count(),
    ])
    setStats({ sessions, vibes, drafts, voiceMemos })
  }

  useEffect(() => {
    return subscribeInstallPrompt(setCanInstall)
  }, [])

  useEffect(() => {
    return subscribePwaUpdateReady((ready) => {
      if (ready) {
        setUpdateCheckState('update-ready')
      }
    })
  }, [])

  const handleCheckForUpdates = async (): Promise<void> => {
    setUpdateCheckState('checking')
    const outcome = await checkForAppUpdate({ force: true })
    setUpdateCheckState(outcome)
  }

  useEffect(() => {
    let active = true
    void (async () => {
      const [loadedSettings, savedKey] = await Promise.all([getSettings(), getApiKey()])
      if (!active) return
      setSettings(loadedSettings)
      setHasSavedKey(savedKey !== null)
      await refreshStats()
    })()
    return () => {
      active = false
    }
  }, [])

  const handleInstallApp = async (): Promise<void> => {
    const outcome = await promptInstall()
    if (outcome === 'accepted') {
      setStatus({ kind: 'ok', text: 'Tagline install started.' })
    } else if (outcome === 'unavailable') {
      setStatus({
        kind: 'ok',
        text: 'Use your browser menu (Install app / Add to Home screen) to install Tagline.',
      })
    }
  }

  const handleExportBackup = async (): Promise<void> => {
    try {
      const json = await buildUniversalBackupFromDb()
      downloadTextFile('tagline_universal_backup.tagline.json', json)
      setStatus({ kind: 'ok', text: 'Exported tagline_universal_backup.tagline.json.' })
    } catch (err) {
      setStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to export backup.',
      })
    }
  }

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const raw = await file.text()
      const parsed = parseUniversalBackup(raw)
      const outcome = await importUniversalBackupIntoDb(parsed)
      const [loadedSettings, savedKey] = await Promise.all([getSettings(), getApiKey()])
      setSettings(loadedSettings)
      setHasSavedKey(savedKey !== null)
      await refreshStats()
      setStatus({
        kind: 'ok',
        text: `Imported ${outcome.sessionsImported} session(s), ${outcome.vibesImported} vibe(s)${
          outcome.settingsRestored ? ', settings' : ''
        }${outcome.apiKeyRestored ? ', API key' : ''}.`,
      })
    } catch (err) {
      setStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not import backup file.',
      })
    }
  }

  return (
    <div className="min-h-dvh bg-ink text-text">
      <div className="mx-auto w-full max-w-2xl px-4 py-4 sm:px-6 sm:py-7">
        <header className="mb-5 flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text"
            aria-label="Back to studio"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-text leading-none">
              Settings
            </h1>
            <p className="text-xs text-text-muted mt-0.5">
              Connection, models, backups &amp; local storage
            </p>
          </div>
        </header>

        {status && (
          <div
            role="status"
            className={`mb-4 rounded-xl border px-4 py-3 text-xs ${
              status.kind === 'ok'
                ? 'border-mint/40 bg-mint/10 text-mint'
                : 'border-danger/40 bg-danger/10 text-danger'
            }`}
          >
            {status.text}
          </div>
        )}

        <div className="space-y-3.5">
          {/* 1. API & models navigation card */}
          <Link
            to="/settings/api"
            className="flex items-center justify-between gap-3 rounded-xl border border-line bg-ink-elevated p-4 hover:border-amber transition-colors group"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="rounded-lg bg-amber/15 p-2 text-amber shrink-0">
                <Cpu className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-text group-hover:text-amber transition-colors">
                    API &amp; models
                  </h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      hasSavedKey ? 'bg-mint/15 text-mint' : 'bg-ink-soft text-text-muted'
                    }`}
                  >
                    {hasSavedKey ? 'Key on file' : 'No key'}
                  </span>
                </div>
                <p className="text-xs text-text-muted truncate mt-0.5 font-mono">
                  {settings.nanogpt_model}
                </p>
                <p className="text-[11px] text-text-muted mt-0.5">
                  {settings.nanogpt_use_subscription ? 'Subscription API' : 'Pay-as-you-go API'}
                  {settings.nanogpt_split_model_enabled ? ' · Split-Model ON' : ''}
                </p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-text-muted group-hover:text-amber shrink-0" />
          </Link>

          {/* 2. Universal backup card */}
          <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-text">Universal backup</h2>
              <p className="text-xs text-text-muted mt-0.5">
                Export or restore sessions, vibes, drafts, settings, and API key as{' '}
                <code className="text-text">.tagline.json</code>.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleExportBackup()}
                className="studio-btn-primary text-xs py-2.5"
              >
                <Download className="h-3.5 w-3.5" />
                Export all
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="studio-btn-outline text-xs py-2.5"
              >
                <Upload className="h-3.5 w-3.5" />
                Import all
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportFile(e)}
                className="hidden"
                aria-label="Import Tagline JSON backup"
              />
            </div>
          </section>

          {/* 3. App & storage card */}
          <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-text-muted" />
                <h2 className="text-sm font-semibold text-text">App &amp; storage</h2>
              </div>
              {!isStandalone && (
                <button
                  type="button"
                  onClick={() => void handleInstallApp()}
                  className="studio-btn-outline text-xs py-1.5 px-3"
                >
                  <Smartphone className="h-3.5 w-3.5 text-mint" />
                  {canInstall ? 'Install Tagline' : 'Install Tagline'}
                </button>
              )}
            </div>

            {isStandalone && (
              <p className="text-xs text-mint">Installed as an app on this device.</p>
            )}

            <div className="grid grid-cols-4 gap-2">
              <div className="rounded-lg border border-line bg-ink-soft px-2.5 py-2 text-center">
                <p className="font-mono text-sm font-semibold text-text">
                  {stats.sessions}
                </p>
                <p className="text-[10px] text-text-muted">Sessions/{MAX_SESSIONS}</p>
              </div>
              <div className="rounded-lg border border-line bg-ink-soft px-2.5 py-2 text-center">
                <p className="font-mono text-sm font-semibold text-text">{stats.vibes}</p>
                <p className="text-[10px] text-text-muted">Vibes</p>
              </div>
              <div className="rounded-lg border border-line bg-ink-soft px-2.5 py-2 text-center">
                <p className="font-mono text-sm font-semibold text-text">{stats.drafts}</p>
                <p className="text-[10px] text-text-muted">Drafts</p>
              </div>
              <div className="rounded-lg border border-line bg-ink-soft px-2.5 py-2 text-center">
                <p className="font-mono text-sm font-semibold text-text">{stats.voiceMemos}</p>
                <p className="text-[10px] text-text-muted">Memos</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/60">
              <button
                type="button"
                disabled={updateCheckState === 'checking'}
                onClick={() => void handleCheckForUpdates()}
                className="studio-btn-outline text-xs py-1.5 px-3"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    updateCheckState === 'checking' ? 'animate-spin text-amber' : 'text-mint'
                  }`}
                />
                Check for updates
              </button>
              {updateCheckState !== 'idle' && (
                <span
                  role="status"
                  className={`text-xs ${
                    updateCheckState === 'update-ready'
                      ? 'text-amber font-medium'
                      : updateCheckState === 'up-to-date'
                        ? 'text-mint'
                        : 'text-text-muted'
                  }`}
                >
                  {updateCheckState === 'checking'
                    ? 'Checking...'
                    : updateCheckState === 'update-ready'
                      ? 'Update ready'
                      : updateCheckState === 'up-to-date'
                        ? 'Up to date'
                        : 'Updates unavailable'}
                </span>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
