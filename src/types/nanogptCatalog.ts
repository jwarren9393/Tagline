export interface NanoGptModelInfo {
  readonly id: string
  readonly name: string
  readonly ownedBy: string
  readonly category: string
  readonly description: string
  readonly contextLength: number | null
  readonly maxOutputTokens: number | null
  readonly inputPricePerMillion: number | null
  readonly outputPricePerMillion: number | null
  readonly supportsReasoning: boolean
  readonly supportsVision: boolean
  readonly subscriptionIncluded: boolean
}

export interface NanoGptUsageWindow {
  readonly used: number
  readonly remaining: number
  readonly limit: number
  readonly resetAt: string | null
}

export interface NanoGptCredits {
  readonly usdBalance: number | null
  readonly nanoBalance: number | null
  readonly subscriptionActive: boolean
  readonly subscriptionState: string
  readonly weeklyTokens: NanoGptUsageWindow | null
  readonly dailyTokens: NanoGptUsageWindow | null
  readonly dailyImages: NanoGptUsageWindow | null
  readonly monthlyUsage: NanoGptUsageWindow | null
  readonly currentPeriodEnd: string | null
  readonly balanceUnavailable: boolean
  readonly subscriptionUnavailable: boolean
}

export interface NanoGptModelRuntimeStats {
  readonly tokensPerSecond: number | null
  readonly ttftMs: number | null
  readonly uptimePercent: number | null
  readonly providerCount: number
}

export const EMPTY_RUNTIME_STATS: NanoGptModelRuntimeStats = {
  tokensPerSecond: null,
  ttftMs: null,
  uptimePercent: null,
  providerCount: 0,
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function isRuntimeStatsEmpty(stats: NanoGptModelRuntimeStats): boolean {
  return (
    stats.tokensPerSecond === null &&
    stats.ttftMs === null &&
    stats.uptimePercent === null &&
    stats.providerCount === 0
  )
}

export function parseModelInfo(map: Record<string, unknown>): NanoGptModelInfo {
  const id = asString(map.id)
  const rawName = asString(map.name)
  const ownedBy =
    asString(map.owned_by) ||
    asString(map.provider) ||
    (id.includes('/') ? id.split('/')[0] : 'other')
  const pricing = asRecord(map.pricing)
  const capabilities = asRecord(map.capabilities)
  const arch = asRecord(map.architecture)
  const subscription = asRecord(map.subscription)

  const categoryRaw =
    asString(map.category) ||
    asString(arch?.modality) ||
    (id.toLowerCase().includes('embed') ? 'embedding' : 'text')

  const inputPrice =
    asNumber(pricing?.prompt) ??
    asNumber(pricing?.input) ??
    asNumber(map.input_cost_per_million)
  const outputPrice =
    asNumber(pricing?.completion) ??
    asNumber(pricing?.output) ??
    asNumber(map.output_cost_per_million)

  return {
    id,
    name: rawName || id,
    ownedBy: ownedBy || 'other',
    category: categoryRaw.toLowerCase(),
    description: asString(map.description),
    contextLength: asNumber(map.context_length) ?? asNumber(map.contextLength),
    maxOutputTokens: asNumber(map.max_output_tokens) ?? asNumber(map.maxOutputTokens),
    inputPricePerMillion: inputPrice,
    outputPricePerMillion: outputPrice,
    supportsReasoning:
      capabilities?.reasoning === true ||
      map.reasoning === true ||
      id.toLowerCase().includes('thinking'),
    supportsVision: capabilities?.vision === true || map.vision === true,
    subscriptionIncluded:
      subscription?.included === true || map.subscription_included === true,
  }
}

export interface UptimeBadgeInfo {
  readonly label: string
  readonly status: 'healthy' | 'degraded' | 'down'
  readonly percent: number
}

function normalizeUptimePercent(raw: number | null): number | null {
  if (raw === null || !Number.isFinite(raw)) return null
  const pct = raw >= 0 && raw <= 1 ? raw * 100 : raw
  return Math.max(0, Math.min(100, pct))
}

export function formatUptimeBadge(uptimePercent: number | null | undefined): UptimeBadgeInfo | null {
  if (uptimePercent === null || uptimePercent === undefined || !Number.isFinite(uptimePercent)) {
    return null
  }
  const percent = Math.max(0, Math.min(100, uptimePercent))
  const rounded = Math.abs(percent - Math.round(percent)) < 0.05 ? String(Math.round(percent)) : percent.toFixed(1)
  if (percent <= 0) {
    return { label: '0% down', status: 'down', percent }
  }
  if (percent >= 95) {
    return { label: `${rounded}% up`, status: 'healthy', percent }
  }
  return { label: `${rounded}% up`, status: 'degraded', percent }
}

export function parseRuntimeStats(map: Record<string, unknown>): NanoGptModelRuntimeStats {
  const providers = Array.isArray(map.providers)
    ? map.providers.map(asRecord).filter((p): p is Record<string, unknown> => p !== null)
    : []

  let bestTps: number | null = asNumber(map.tokensPerSecond) ?? asNumber(map.tps)
  let bestTtft: number | null = asNumber(map.ttftMs) ?? asNumber(map.ttft)
  let bestUptime: number | null = normalizeUptimePercent(
    asNumber(map.uptime) ?? asNumber(map.uptimePercent) ?? asNumber(map.uptime_percent),
  )

  for (const p of providers) {
    const tps =
      asNumber(p.tokensPerSecond) ??
      asNumber(p.tokens_per_second) ??
      asNumber(p.tps) ??
      asNumber(p.throughput)
    if (tps !== null && (bestTps === null || tps > bestTps)) {
      bestTps = tps
    }

    const ttft =
      asNumber(p.ttftMs) ??
      asNumber(p.ttft_ms) ??
      asNumber(p.ttft) ??
      asNumber(p.latencyMs) ??
      asNumber(p.latency_ms)
    if (ttft !== null && (bestTtft === null || ttft < bestTtft)) {
      bestTtft = ttft
    }

    const rawUptime = asNumber(p.uptime) ?? asNumber(p.uptimePercent) ?? asNumber(p.uptime_percent)
    const uptime = normalizeUptimePercent(rawUptime)
    if (uptime !== null && (bestUptime === null || uptime > bestUptime)) {
      bestUptime = uptime
    }
  }

  return {
    tokensPerSecond: bestTps,
    ttftMs: bestTtft,
    uptimePercent: bestUptime,
    providerCount: providers.length,
  }
}

const PROVIDER_ORDER = [
  'openai',
  'anthropic',
  'google',
  'deepseek',
  'x-ai',
  'meta-llama',
  'mistralai',
  'qwen',
]

export const NanoGptCatalogFilters = {
  compareProviders(a: string, b: string): number {
    const la = a.toLowerCase()
    const lb = b.toLowerCase()
    const ia = PROVIDER_ORDER.indexOf(la)
    const ib = PROVIDER_ORDER.indexOf(lb)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return la.localeCompare(lb)
  },

  formatContextLength(tokens: number | null): string {
    if (tokens === null || tokens <= 0) return '—'
    if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`
    if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`
    return String(tokens)
  },

  formatProviderLabel(ownedBy: string): string {
    const map: Record<string, string> = {
      openai: 'OpenAI',
      anthropic: 'Anthropic',
      google: 'Google',
      deepseek: 'DeepSeek',
      'x-ai': 'xAI',
      'meta-llama': 'Meta',
      mistralai: 'Mistral',
      qwen: 'Qwen',
    }
    const lower = ownedBy.toLowerCase()
    return map[lower] ?? ownedBy
  },
} as const
