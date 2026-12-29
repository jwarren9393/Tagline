import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import {
  ArrowLeft,
  Check,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  RefreshCw,
  Star,
} from 'lucide-react'
import { BrowseModelsSheet } from '@/components/BrowseModelsSheet'
import { CreditsSheet } from '@/components/CreditsSheet'
import {
  clearApiKey,
  getApiKey,
  getSettings,
  resolveBaseUrl,
  resolveFastModel,
  saveSettings,
  setApiKey,
} from '@/db/taglineDb'
import { NanoGptCatalogService } from '@/services/nanogptCatalogService'
import {
  NanoGptCatalogFilters,
  type NanoGptModelInfo,
  type NanoGptModelRuntimeStats,
} from '@/types/nanogptCatalog'
import { DEFAULT_APP_SETTINGS, type AppSettings } from '@/types/tagline'

const RECOMMENDED_MODELS = [
  { id: 'openai/gpt-4o', label: 'GPT-4o' },
  { id: 'anthropic/claude-3.7-sonnet', label: 'Claude 3.7 Sonnet' },
  { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { id: 'deepseek/deepseek-chat', label: 'DeepSeek V3' },
]

function formatPrice(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  if (value === 0) return 'Free'
  return `$${value < 0.01 ? value.toFixed(4) : value.toFixed(2)}/M`
}

export function ApiConnectionScreen() {
  const catalogService = useMemo(() => new NanoGptCatalogService(), [])
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS)
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [hasSavedKey, setHasSavedKey] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const [models, setModels] = useState<NanoGptModelInfo[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [minContext, setMinContext] = useState<number>(0)
  const [providerFilter, setProviderFilter] = useState<string>('all')

  const [primaryStats, setPrimaryStats] = useState<NanoGptModelRuntimeStats | null>(null)
  const [fastStats, setFastStats] = useState<NanoGptModelRuntimeStats | null>(null)

  const [manualModelId, setManualModelId] = useState(DEFAULT_APP_SETTINGS.nanogpt_model)
  const [manualFastId, setManualFastId] = useState('')
  const [editingFastId, setEditingFastId] = useState(false)

  const [browseTarget, setBrowseTarget] = useState<'primary' | 'fast' | null>(null)
  const [creditsOpen, setCreditsOpen] = useState(false)

  const baseUrl = resolveBaseUrl(settings.nanogpt_use_subscription)
  const effectiveFast = resolveFastModel(settings)

  const loadCatalog = async (): Promise<void> => {
    setCatalogLoading(true)
    try {
      const list = await catalogService.listModels(baseUrl)
      setModels(list)
    } catch {
      // Keep UI usable offline / without key
    } finally {
      setCatalogLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    void (async () => {
      const [loadedSettings, savedKey] = await Promise.all([getSettings(), getApiKey()])
      if (!active) return
      setSettings(loadedSettings)
      setManualModelId(loadedSettings.nanogpt_model)
      setManualFastId(loadedSettings.nanogpt_fast_model)
      setHasSavedKey(savedKey !== null)
      if (savedKey) {
        void loadCatalog()
      }
    })()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let active = true
    if (!hasSavedKey || !settings.nanogpt_model) return
    void catalogService
      .fetchRuntimeStats(settings.nanogpt_model)
      .then((s) => {
        if (active) setPrimaryStats(s)
      })
      .catch(() => {
        if (active) setPrimaryStats(null)
      })
    return () => {
      active = false
    }
  }, [catalogService, hasSavedKey, settings.nanogpt_model])

  useEffect(() => {
    let active = true
    if (!hasSavedKey || !settings.nanogpt_split_model_enabled || !effectiveFast) return
    void catalogService
      .fetchRuntimeStats(effectiveFast)
      .then((s) => {
        if (active) setFastStats(s)
      })
      .catch(() => {
        if (active) setFastStats(null)
      })
    return () => {
      active = false
    }
  }, [catalogService, effectiveFast, hasSavedKey, settings.nanogpt_split_model_enabled])

  const updateSettings = async (patch: Partial<AppSettings>, message?: string): Promise<void> => {
    const next = await saveSettings(patch)
    setSettings(next)
    if (patch.nanogpt_model !== undefined) setManualModelId(next.nanogpt_model)
    if (patch.nanogpt_fast_model !== undefined) setManualFastId(next.nanogpt_fast_model)
    if (message) setStatus({ kind: 'ok', text: message })
  }

  const handleSaveKey = async (): Promise<void> => {
    const trimmed = apiKeyInput.trim()
    if (!trimmed) return
    await setApiKey(trimmed)
    setHasSavedKey(true)
    setApiKeyInput('')
    setStatus({ kind: 'ok', text: 'API key saved locally in IndexedDB.' })
    void loadCatalog()
  }

  const handleRemoveKey = async (): Promise<void> => {
    await clearApiKey()
    setApiKeyInput('')
    setHasSavedKey(false)
    setStatus({ kind: 'ok', text: 'Saved API key removed.' })
  }

  const handleToggleFavorite = async (modelId: string): Promise<void> => {
    const favs = new Set(settings.favorite_models)
    if (favs.has(modelId)) favs.delete(modelId)
    else favs.add(modelId)
    await updateSettings({ favorite_models: [...favs] })
  }

  const providers = useMemo(() => {
    const set = new Set<string>()
    for (const m of models) set.add(m.ownedBy)
    return [...set].sort(NanoGptCatalogFilters.compareProviders)
  }, [models])

  const filteredModelsCount = useMemo(() => {
    return models.filter((m) => {
      if (minContext > 0 && (m.contextLength ?? 0) < minContext) return false
      if (providerFilter !== 'all' && m.ownedBy !== providerFilter) return false
      return true
    }).length
  }, [models, minContext, providerFilter])

  const selectedModelInfo = useMemo(
    () => models.find((m) => m.id === settings.nanogpt_model) ?? null,
    [models, settings.nanogpt_model],
  )
  const fastModelInfo = useMemo(
    () => models.find((m) => m.id === effectiveFast) ?? null,
    [models, effectiveFast],
  )

  const isPrimaryFav = settings.favorite_models.includes(settings.nanogpt_model)

  const capabilityTags = useMemo(() => {
    const tags: string[] = []
    if (selectedModelInfo?.supportsVision) tags.push('Vision')
    if (selectedModelInfo?.supportsReasoning) tags.push('Reasoning')
    if (selectedModelInfo?.category === 'text') tags.push('Tools')
    if (selectedModelInfo) tags.push('JSON')
    return tags
  }, [selectedModelInfo])

  return (
    <div className="min-h-dvh bg-ink text-text pb-14">
      <div className="mx-auto w-full max-w-2xl px-4 py-4 sm:px-6 sm:py-7 space-y-4">
        <header className="flex items-center gap-3">
          <Link
            to="/settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-ink-elevated text-text-muted hover:text-text"
            aria-label="Back to Settings"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-text leading-none">
              API &amp; connection
            </h1>
            <p className="text-xs text-text-muted mt-0.5">
              NanoGPT key, billing endpoint &amp; model routing
            </p>
          </div>
        </header>

        {status && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-2.5 text-xs ${
              status.kind === 'ok'
                ? 'border-mint/40 bg-mint/10 text-mint'
                : 'border-danger/40 bg-danger/10 text-danger'
            }`}
          >
            {status.text}
          </div>
        )}

        {/* API Key Section */}
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-amber" />
              <h2 className="text-sm font-semibold text-text">API key</h2>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                hasSavedKey ? 'bg-mint/15 text-mint' : 'bg-ink-soft text-text-muted'
              }`}
            >
              {hasSavedKey && <Check className="h-3 w-3" />}
              {hasSavedKey ? 'Key on file' : 'No key saved'}
            </span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="replace-api-key" className="block text-xs text-text-muted">
              Replace API key
            </label>
            <div className="relative">
              <input
                id="replace-api-key"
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
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-text-muted hover:text-text cursor-pointer"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!apiKeyInput.trim()}
              onClick={() => void handleSaveKey()}
              className="studio-btn-primary text-xs py-2"
            >
              Save API key
            </button>
            <button
              type="button"
              disabled={!hasSavedKey}
              onClick={() => void handleRemoveKey()}
              className="studio-btn-outline text-xs py-2 text-danger"
            >
              Remove saved key
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCreditsOpen(true)}
            className="studio-btn-outline w-full text-xs py-2"
          >
            <CreditCard className="h-3.5 w-3.5 text-mint" />
            See remaining credits
          </button>
        </section>

        {/* Use subscription API toggle */}
        <section className="rounded-xl border border-line bg-ink-elevated p-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text">Use subscription API</p>
            <p className="mt-0.5 break-all font-mono text-[11px] text-mint">{baseUrl}</p>
            <p className="mt-0.5 text-[11px] text-text-muted">
              Toggle off to route requests to NanoGPT pay-as-you-go billing.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.nanogpt_use_subscription}
            aria-label="Use subscription API"
            onClick={() =>
              void updateSettings(
                { nanogpt_use_subscription: !settings.nanogpt_use_subscription },
                !settings.nanogpt_use_subscription
                  ? 'Switched to Subscription API.'
                  : 'Switched to Pay-as-you-go API.',
              )
            }
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
              settings.nanogpt_use_subscription ? 'bg-amber' : 'bg-line'
            }`}
          >
            <span
              className={`block h-4 w-4 rounded-full bg-ink transition-transform ${
                settings.nanogpt_use_subscription ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </section>

        {/* AI model section */}
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-text">AI model</h2>
              <p className="text-[11px] text-text-muted">
                {models.length > 0
                  ? `${filteredModelsCount} of ${models.length} models · ${providers.length} providers`
                  : 'Refresh to load live catalog & runtime stats'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadCatalog()}
              aria-label="Refresh model catalog"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-ink-soft text-text-muted hover:text-text cursor-pointer"
            >
              {catalogLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Recommended quick-pick chips */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-text-muted">
              Recommended for Tagline lyrics
            </p>
            <div className="flex flex-wrap gap-1.5">
              {RECOMMENDED_MODELS.map((rec) => {
                const active = settings.nanogpt_model === rec.id
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() =>
                      void updateSettings({ nanogpt_model: rec.id }, `Selected ${rec.label}.`)
                    }
                    className={`rounded-full px-2.5 py-1 text-xs border transition-colors cursor-pointer ${
                      active
                        ? 'border-amber bg-amber/15 text-amber font-medium'
                        : 'border-line bg-ink-soft text-text hover:border-amber'
                    }`}
                  >
                    {rec.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Filters */}
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Min context"
              value={minContext}
              onChange={(e) => setMinContext(Number(e.target.value))}
              className="studio-input text-xs py-1.5"
            >
              <option value={0}>Min context: Any</option>
              <option value={32000}>Min context: 32k+</option>
              <option value={64000}>Min context: 64k+</option>
              <option value={128000}>Min context: 128k+</option>
            </select>
            <select
              aria-label="Provider filter"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="studio-input text-xs py-1.5"
            >
              <option value="all">Provider: All</option>
              {providers.map((p) => (
                <option key={p} value={p}>
                  {NanoGptCatalogFilters.formatProviderLabel(p)}
                </option>
              ))}
            </select>
          </div>

          {/* Inline Favorites quick-pick pills */}
          {settings.favorite_models.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-text-muted">Favorites</p>
              <div className="flex flex-wrap gap-1.5">
                {settings.favorite_models.map((fav) => (
                  <button
                    key={fav}
                    type="button"
                    onClick={() =>
                      void updateSettings({ nanogpt_model: fav }, `Selected ${fav}.`)
                    }
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-mono border cursor-pointer ${
                      settings.nanogpt_model === fav
                        ? 'border-mint bg-mint/15 text-mint'
                        : 'border-line bg-ink-soft text-text-muted hover:text-text'
                    }`}
                  >
                    <Star className="h-2.5 w-2.5 fill-amber text-amber" />
                    {fav}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Rich Selected Model Card */}
          <div className="rounded-xl border border-line bg-ink-soft p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text truncate">
                  {selectedModelInfo?.name || settings.nanogpt_model}
                </p>
                <p className="font-mono text-[11px] text-text-muted truncate">
                  {settings.nanogpt_model}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBrowseTarget('primary')}
                className="studio-btn-outline text-[11px] py-1 px-2.5 shrink-0"
              >
                Browse
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
              <span className="rounded bg-ink-elevated border border-line px-1.5 py-0.5 text-text">
                Ctx {NanoGptCatalogFilters.formatContextLength(selectedModelInfo?.contextLength ?? null)}
              </span>
              <span className="rounded bg-ink-elevated border border-line px-1.5 py-0.5 text-text">
                Out {NanoGptCatalogFilters.formatContextLength(selectedModelInfo?.maxOutputTokens ?? null)}
              </span>
              {primaryStats?.tokensPerSecond !== null && primaryStats?.tokensPerSecond !== undefined && (
                <span className="rounded bg-ink-elevated border border-mint/40 px-1.5 py-0.5 text-mint">
                  {Math.round(primaryStats.tokensPerSecond)} TPS
                </span>
              )}
              {primaryStats?.ttftMs !== null && primaryStats?.ttftMs !== undefined && (
                <span className="rounded bg-ink-elevated border border-amber/40 px-1.5 py-0.5 text-amber">
                  {Math.round(primaryStats.ttftMs)} ms TTFT
                </span>
              )}
              {primaryStats?.uptimePercent !== null && primaryStats?.uptimePercent !== undefined && (
                <span className="rounded bg-ink-elevated border border-line px-1.5 py-0.5 text-text">
                  {primaryStats.uptimePercent.toFixed(1)}% uptime
                </span>
              )}
            </div>

            {capabilityTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {capabilityTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-amber/10 border border-amber/30 px-2 py-0.5 text-[10px] text-amber font-medium"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

            {selectedModelInfo?.description && (
              <p className="text-[11px] text-text-muted leading-relaxed line-clamp-3">
                {selectedModelInfo.description}
              </p>
            )}
          </div>
        </section>

        {/* Split-Model Mode */}
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <Layers className="mt-0.5 h-4 w-4 shrink-0 text-mint" />
              <div>
                <p className="text-sm font-medium text-text">Split-Model Mode</p>
                <p className="mt-0.5 text-xs text-text-muted">
                  Route planning &amp; style passes to a fast model; keep lyric drafting on primary.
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
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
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

          <p className="text-[11px] text-text-muted leading-relaxed">
            Tip: Keep a fast model (like DeepSeek Flash) for Style, DNA, Rhymes &amp; Glossary, and pick a stronger creative model for Lyric Drafting/Rewrites for richer, less generic lyrics.
          </p>

          {settings.nanogpt_split_model_enabled && (
            <div className="rounded-xl border border-line bg-ink-soft p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-text">Fast / Prep Model</p>
                  <p className="font-mono text-[11px] text-mint truncate mt-0.5">
                    {effectiveFast}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                <span className="rounded bg-ink-elevated border border-line px-1.5 py-0.5 text-text">
                  In {formatPrice(fastModelInfo?.inputPricePerMillion ?? null)}
                </span>
                <span className="rounded bg-ink-elevated border border-line px-1.5 py-0.5 text-text">
                  Out {formatPrice(fastModelInfo?.outputPricePerMillion ?? null)}
                </span>
                {fastStats?.tokensPerSecond !== null && fastStats?.tokensPerSecond !== undefined && (
                  <span className="rounded bg-ink-elevated border border-mint/40 px-1.5 py-0.5 text-mint">
                    {Math.round(fastStats.tokensPerSecond)} TPS
                  </span>
                )}
              </div>

              {editingFastId && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Fast model ID"
                    value={manualFastId}
                    onChange={(e) => setManualFastId(e.target.value)}
                    placeholder={settings.nanogpt_model}
                    className="studio-input font-mono text-xs py-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void updateSettings(
                        { nanogpt_fast_model: manualFastId.trim() },
                        'Fast model updated.',
                      )
                      setEditingFastId(false)
                    }}
                    className="studio-btn-primary text-xs py-1.5 px-3"
                  >
                    Apply
                  </button>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setBrowseTarget('fast')}
                  className="studio-btn-outline text-[11px] py-1 px-2.5"
                >
                  Choose fast model
                </button>
                <button
                  type="button"
                  onClick={() => setEditingFastId((v) => !v)}
                  className="studio-btn-outline text-[11px] py-1 px-2.5"
                >
                  Set ID
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void updateSettings(
                      { nanogpt_fast_model: '' },
                      'Fast model reset to primary.',
                    )
                  }
                  className="studio-btn-outline text-[11px] py-1 px-2.5"
                >
                  Reset to primary
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Manual Model ID + Star favorite + Save CTA */}
        <section className="rounded-xl border border-line bg-ink-elevated p-4 space-y-3">
          <label htmlFor="manual-model-id" className="block text-xs font-medium text-text-muted">
            Model ID
          </label>
          <div className="flex gap-2">
            <input
              id="manual-model-id"
              type="text"
              value={manualModelId}
              onChange={(e) => setManualModelId(e.target.value)}
              placeholder="openai/gpt-4o"
              className="studio-input font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => void handleToggleFavorite(manualModelId.trim() || settings.nanogpt_model)}
              aria-label={isPrimaryFav ? 'Remove model from favorites' : 'Favorite model'}
              className="studio-btn-outline px-2.5 shrink-0"
            >
              <Star className={`h-4 w-4 ${isPrimaryFav ? 'fill-amber text-amber' : 'text-text-muted'}`} />
            </button>
          </div>
          <button
            type="button"
            onClick={() =>
              void updateSettings(
                { nanogpt_model: manualModelId.trim() || DEFAULT_APP_SETTINGS.nanogpt_model },
                'Model & connection saved.',
              )
            }
            className="studio-btn-primary w-full py-2.5 text-xs"
          >
            Save model &amp; connection
          </button>
        </section>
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
        onToggleFavorite={(modelId) => void handleToggleFavorite(modelId)}
      />

      <CreditsSheet open={creditsOpen} onClose={() => setCreditsOpen(false)} />
    </div>
  )
}
