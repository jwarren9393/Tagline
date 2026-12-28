import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router'
import {
  ArrowLeft,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  buildUniversalBackupFromDb,
  downloadTextFile,
  importUniversalBackupIntoDb,
  parseUniversalBackup,
} from '@/backup/exportService'
import { BrowseModelsSheet } from '@/components/BrowseModelsSheet'
import { CreditsSheet } from '@/components/CreditsSheet'
import {
  MAX_SESSIONS,
  clearApiKey,
  db,
  getApiKey,
  getSettings,
  resolveBaseUrl,
  resolveFastModel,
  saveSettings,
  setApiKey,
} from '@/db/taglineDb'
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
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [hasSavedKey, setHasSavedKey] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [browseTarget, setBrowseTarget] = useState<'primary' | 'fast' | null>(null)
  const [creditsOpen, setCreditsOpen] = useState(false)
  const [stats, setStats] = useState<DbStats>({ sessions: 0, vibes: 0, drafts: 0, voiceMemos: 0 })
  const [canInstall, setCanInstall] = useState(false)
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

  const handleInstallApp = async (): Promise<void> => {
    const outcome = await promptInstall()
    if (outcome === 'accepted') {
      setStatus({ kind: 'ok', text: 'Tagline install started.' })
    } else if (outcome === 'unavailable') {
      setStatus({
        kind: 'ok',
        text: 'Use your browser menu (Add to Home screen / Install app) to install Tagline.',
      })
    }
  }

  useEffect(() => {
    let active = true
    void (async () => {
      const [loadedSettings, savedKey] = await Promise.all([getSettings(), getApiKey()])
      if (!active) return
      setSettings(loadedSettings)
      setHasSavedKey(savedKey !== null)
      setApiKeyInput(savedKey ?? '')
      await refreshStats()
    })()
    return () => {
      active = false
    }
  }, [])

  const updateSettings = async (patch: Partial<AppSettings>, message?: string): Promise<void> => {
    const next = await saveSettings(patch)
    setSettings(next)
    if (message) setStatus({ kind: 'ok', text: message })
  }

  const handleSaveKey = async (): Promise<void> => {
    const trimmed = apiKeyInput.trim()
    await setApiKey(trimmed)
    setHasSavedKey(trimmed.length > 0)
    setStatus({
      kind: 'ok',
      text: trimmed.length > 0 ? 'NanoGPT API key saved locally in IndexedDB.' : 'API key cleared.',
    })
  }

  const handleClearKey = async (): Promise<void> => {
    await clearApiKey()
    setApiKeyInput('')
    setHasSavedKey(false)
    setStatus({ kind: 'ok', text: 'API key removed from local storage.' })
  }

  const handleToggleFavoriteModel = async (modelId: string): Promise<void> => {
    const favs = new Set(settings.favorite_models)
    if (favs.has(modelId)) {
      favs.delete(modelId)
    } else {
      favs.add(modelId)
    }
    await updateSettings({ favorite_models: [...favs] })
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
      setApiKeyInput(savedKey ?? '')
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

  const baseUrl = resolveBaseUrl(settings.nanogpt_use_subscription)
  const effectiveFast = resolveFastModel(settings)

  return (
    <div className="min-h-dvh bg-ink text-text">
      <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
        <header className="mb-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/" className="studio-btn-outline px-2.5 py-2" aria-label="Back to studio">
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
                Settings
              </h1>
              <p className="text-xs text-text-muted">
                NanoGPT API, model routing &amp; portable backups
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCreditsOpen(true)}
            className="studio-btn-outline text-xs"
          >
            <CreditCard className="h-4 w-4 text-mint" />
            Credits
          </button>
        </header>

        {status && (
          <div
            role="status"
            className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
              status.kind === 'ok'
                ? 'border-mint/40 bg-mint/10 text-mint'
                : 'border-danger/40 bg-danger/10 text-danger'
            }`}
          >
            {status.text}
          </div>
        )}

        <div className="space-y-5">
          {/* API Key */}
          <section className="rounded-xl border border-line bg-ink-elevated p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-amber" />
                <h2 className="font-display text-lg font-semibold text-text">NanoGPT API Key</h2>
              </div>
              <span
                className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                  hasSavedKey ? 'bg-mint/15 text-mint' : 'bg-ink-soft text-text-muted'
                }`}
              >
                {hasSavedKey ? 'Saved locally' : 'Not set'}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-text-muted">
              Stored only in this browser&apos;s IndexedDB. Never sent to Tagline servers or logged.
            </p>
            <div className="mt-3 flex gap-2">
              <div className="relative flex-1">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="sk-nanogpt-…"
                  aria-label="NanoGPT API key"
                  autoComplete="off"
                  className="studio-input pr-10 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-text-muted hover:text-text"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveKey()}
                className="studio-btn-primary shrink-0"
              >
                Save
              </button>
              {hasSavedKey && (
                <button
                  type="button"
                  onClick={() => void handleClearKey()}
                  className="studio-btn-outline shrink-0 px-2.5 text-danger"
                  aria-label="Clear API key"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </section>

          {/* Endpoint & Models */}
          <section className="space-y-4 rounded-xl border border-line bg-ink-elevated p-5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber" />
              <h2 className="font-display text-lg font-semibold text-text">Billing &amp; Models</h2>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-ink-soft p-3.5">
              <div>
                <p className="text-sm font-medium text-text">Use Subscription endpoint</p>
                <p className="mt-0.5 break-all font-mono text-[11px] text-text-muted">{baseUrl}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.nanogpt_use_subscription}
                aria-label="Use Subscription endpoint"
                onClick={() =>
                  void updateSettings(
                    { nanogpt_use_subscription: !settings.nanogpt_use_subscription },
                    !settings.nanogpt_use_subscription
                      ? 'Switched to Subscription endpoint.'
                      : 'Switched to Pay-as-you-go endpoint.',
                  )
                }
                className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                  settings.nanogpt_use_subscription ? 'bg-amber' : 'bg-line'
                }`}
              >
                <span
                  className={`block h-4 w-4 rounded-full bg-ink transition-transform ${
                    settings.nanogpt_use_subscription ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-2">
              <label htmlFor="primary-model" className="block text-xs font-medium text-text-muted">
                Primary model
              </label>
              <div className="flex gap-2">
                <input
                  id="primary-model"
                  type="text"
                  value={settings.nanogpt_model}
                  onChange={(e) => setSettings((s) => ({ ...s, nanogpt_model: e.target.value }))}
                  onBlur={() =>
                    void updateSettings(
                      { nanogpt_model: settings.nanogpt_model.trim() || DEFAULT_APP_SETTINGS.nanogpt_model },
                      'Primary model updated.',
                    )
                  }
                  className="studio-input font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setBrowseTarget('primary')}
                  className="studio-btn-outline shrink-0 text-xs"
                >
                  Browse Models
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-ink-soft p-3.5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start gap-2.5">
                  <Layers className="mt-0.5 h-4 w-4 shrink-0 text-mint" />
                  <div>
                    <p className="text-sm font-medium text-text">Split-Model Mode</p>
                    <p className="mt-0.5 text-xs text-text-muted">
                      Route planning &amp; style passes to a fast model; keep draft, anti-slop &amp;
                      optimize on your primary model.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.nanogpt_split_model_enabled}
                  aria-label="Split-Model Mode"
                  onClick={() =>
                    void updateSettings(
                      { nanogpt_split_model_enabled: !settings.nanogpt_split_model_enabled },
                      !settings.nanogpt_split_model_enabled
                        ? 'Split-Model Mode enabled.'
                        : 'Split-Model Mode disabled.',
                    )
                  }
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                    settings.nanogpt_split_model_enabled ? 'bg-mint' : 'bg-line'
                  }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-ink transition-transform ${
                      settings.nanogpt_split_model_enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {settings.nanogpt_split_model_enabled && (
                <div className="mt-3 space-y-1.5 border-t border-line pt-3">
                  <label htmlFor="fast-model" className="block text-xs font-medium text-text-muted">
                    Fast model (optional — falls back to primary)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="fast-model"
                      type="text"
                      value={settings.nanogpt_fast_model}
                      placeholder={settings.nanogpt_model}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, nanogpt_fast_model: e.target.value }))
                      }
                      onBlur={() =>
                        void updateSettings(
                          { nanogpt_fast_model: settings.nanogpt_fast_model.trim() },
                          'Fast model updated.',
                        )
                      }
                      className="studio-input font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setBrowseTarget('fast')}
                      className="studio-btn-outline shrink-0 text-xs"
                    >
                      Browse
                    </button>
                  </div>
                  <p className="text-[11px] text-text-muted">
                    Effective fast model: <span className="font-mono text-text">{effectiveFast}</span>
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* Install App */}
          <section className="rounded-xl border border-line bg-ink-elevated p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-mint" />
              <h2 className="font-display text-lg font-semibold text-text">Install Tagline</h2>
            </div>
            {isStandalone ? (
              <p className="text-xs text-mint">
                Tagline is running as an installed app on this device.
              </p>
            ) : canInstall ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-text-muted">
                  Install Tagline for instant offline launch and a full-screen mobile studio.
                </p>
                <button
                  type="button"
                  onClick={() => void handleInstallApp()}
                  className="studio-btn-primary text-xs shrink-0"
                >
                  Install Tagline
                </button>
              </div>
            ) : (
              <p className="text-xs text-text-muted leading-relaxed">
                On Android Chrome, open the <span className="text-text font-medium">⋮</span> menu
                and tap <span className="text-text font-medium">Install app</span> (or{' '}
                <span className="text-text font-medium">Add to Home screen</span>). On iOS Safari,
                tap Share → Add to Home Screen.
              </p>
            )}
          </section>

          {/* Local Data & Backups */}
          <section className="space-y-4 rounded-xl border border-line bg-ink-elevated p-5">
            <div>
              <h2 className="font-display text-lg font-semibold text-text">
                Local Storage &amp; Backups
              </h2>
              <p className="mt-1 text-xs text-text-muted">
                All data stays in IndexedDB (<code className="text-text">tagline_pwa</code>). Export
                a portable <code className="text-text">.tagline.json</code> universal backup anytime.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border border-line bg-ink-soft px-3 py-2.5">
                <p className="text-[11px] text-text-muted">Sessions</p>
                <p className="font-display text-lg font-semibold text-text">
                  {stats.sessions} <span className="text-xs font-normal text-text-muted">/ {MAX_SESSIONS}</span>
                </p>
              </div>
              <div className="rounded-lg border border-line bg-ink-soft px-3 py-2.5">
                <p className="text-[11px] text-text-muted">Vibe Vault</p>
                <p className="font-display text-lg font-semibold text-text">{stats.vibes}</p>
              </div>
              <div className="rounded-lg border border-line bg-ink-soft px-3 py-2.5">
                <p className="text-[11px] text-text-muted">Drafts</p>
                <p className="font-display text-lg font-semibold text-text">{stats.drafts}</p>
              </div>
              <div className="rounded-lg border border-line bg-ink-soft px-3 py-2.5">
                <p className="text-[11px] text-text-muted">Voice Memos</p>
                <p className="font-display text-lg font-semibold text-text">{stats.voiceMemos}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExportBackup()}
                className="studio-btn-primary text-xs"
              >
                <Download className="h-4 w-4" />
                Export Universal Backup
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="studio-btn-outline text-xs"
              >
                <Upload className="h-4 w-4" />
                Import .tagline.json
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
        </div>
      </div>

      <BrowseModelsSheet
        open={browseTarget !== null}
        title={browseTarget === 'fast' ? 'Select Fast Model' : 'Browse NanoGPT Models'}
        selectedModel={browseTarget === 'fast' ? settings.nanogpt_fast_model : settings.nanogpt_model}
        favoriteModels={settings.favorite_models}
        baseUrl={baseUrl}
        onClose={() => setBrowseTarget(null)}
        onSelect={(modelId) => {
          if (browseTarget === 'fast') {
            void updateSettings({ nanogpt_fast_model: modelId }, `Fast model set to ${modelId}.`)
          } else {
            void updateSettings({ nanogpt_model: modelId }, `Primary model set to ${modelId}.`)
          }
        }}
        onToggleFavorite={(modelId) => void handleToggleFavoriteModel(modelId)}
      />

      <CreditsSheet open={creditsOpen} onClose={() => setCreditsOpen(false)} />
    </div>
  )
}
