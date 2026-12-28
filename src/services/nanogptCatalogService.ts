import {
  EMPTY_RUNTIME_STATS,
  NanoGptCatalogFilters,
  isRuntimeStatsEmpty,
  parseModelInfo,
  parseRuntimeStats,
  type NanoGptCredits,
  type NanoGptModelInfo,
  type NanoGptModelRuntimeStats,
  type NanoGptUsageWindow,
} from '@/types/nanogptCatalog'
import {
  NanoGptError,
  defaultSettingsAccessor,
  type NanoGptSettingsAccessor,
} from '@/services/nanogptClient'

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

function asDateIso(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value < 100_000_000_000 ? value * 1000 : value
    return new Date(ms).toISOString()
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
  }
  return null
}

function parseUsageWindow(
  subscription: Record<string, unknown> | null,
  key: string,
  limitOverride: number | null,
): NanoGptUsageWindow | null {
  if (!subscription) return null
  const usage = asRecord(subscription.usage) ?? subscription
  const node = usage[key]
  const nodeMap = asRecord(node)
  if (nodeMap) {
    const used = asNumber(nodeMap.used) ?? asNumber(nodeMap.value) ?? 0
    const rem = asNumber(nodeMap.remaining)
    const limit = asNumber(nodeMap.limit) ?? limitOverride ?? used + (rem ?? 0)
    return {
      used,
      remaining: rem ?? limit - used,
      limit,
      resetAt: asDateIso(nodeMap.resetAt ?? nodeMap.resetsAt),
    }
  }
  const used = asNumber(node)
  if (used === null && limitOverride === null) return null
  const limit = limitOverride ?? 0
  const u = used ?? 0
  return { used: u, remaining: limit - u, limit, resetAt: null }
}

/**
 * Live model catalog, credits/usage, and session-cached runtime stats for NanoGPT.
 * Falls back to the stateless `/api/nanogpt/*` Worker pass-through if a browser
 * CORS error occurs on balance/usage/providers endpoints.
 */
export class NanoGptCatalogService {
  private readonly settings: NanoGptSettingsAccessor
  private readonly fetchImpl: typeof fetch
  private readonly runtimeCache = new Map<string, NanoGptModelRuntimeStats>()

  constructor(
    options: {
      settings?: NanoGptSettingsAccessor
      fetchImpl?: typeof fetch
    } = {},
  ) {
    this.settings = options.settings ?? defaultSettingsAccessor
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  }

  cachedRuntimeStats(modelId: string): NanoGptModelRuntimeStats {
    return this.runtimeCache.get(modelId.trim()) ?? EMPTY_RUNTIME_STATS
  }

  clearRuntimeStatsCache(): void {
    this.runtimeCache.clear()
  }

  private async authHeaders(requireKey = true): Promise<Record<string, string>> {
    const apiKey = await this.settings.getApiKey()
    if (requireKey && (!apiKey || apiKey.trim().length === 0)) {
      throw new NanoGptError('Add your NanoGPT API key in Settings first.')
    }
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (apiKey && apiKey.trim().length > 0) {
      headers.Authorization = `Bearer ${apiKey.trim()}`
      headers['x-api-key'] = apiKey.trim()
    }
    return headers
  }

  private async fetchWithProxyFallback(
    directUrl: string,
    proxyUrl: string,
    init: RequestInit,
  ): Promise<Response> {
    try {
      return await this.fetchImpl(directUrl, init)
    } catch {
      return this.fetchImpl(proxyUrl, init)
    }
  }

  async listModels(baseUrlOverride?: string): Promise<NanoGptModelInfo[]> {
    const root = (baseUrlOverride ?? (await this.settings.getBaseUrl()))
      .trim()
      .replace(/\/+$/, '')
    const url = `${root}/models?detailed=true`

    let response: Response
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers: await this.authHeaders(false),
      })
    } catch {
      throw new NanoGptError('Could not reach NanoGPT to load models. Check your internet.')
    }

    if (response.status === 401) {
      throw new NanoGptError('NanoGPT rejected the API key while loading models.', 401)
    }
    if (!response.ok) {
      throw new NanoGptError(`Could not load models (${response.status}).`, response.status)
    }

    const decoded = (await response.json()) as unknown
    const map = asRecord(decoded)
    const data = map?.data
    if (!Array.isArray(data)) {
      throw new NanoGptError('NanoGPT returned an unexpected models list.')
    }

    const models: NanoGptModelInfo[] = []
    const seen = new Set<string>()
    for (const item of data) {
      const itemMap = asRecord(item)
      if (!itemMap) continue
      const id = typeof itemMap.id === 'string' ? itemMap.id.trim() : ''
      if (id.length === 0 || seen.has(id)) continue
      seen.add(id)
      models.push(parseModelInfo(itemMap))
    }

    this.clearRuntimeStatsCache()
    models.sort((a, b) => {
      const byOwner = NanoGptCatalogFilters.compareProviders(a.ownedBy, b.ownedBy)
      if (byOwner !== 0) return byOwner
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    })
    return models
  }

  async getCredits(): Promise<NanoGptCredits> {
    const headers = await this.authHeaders(true)

    let balanceResponse: Response
    let subscriptionResponse: Response
    try {
      ;[balanceResponse, subscriptionResponse] = await Promise.all([
        this.fetchWithProxyFallback(
          'https://nano-gpt.com/api/check-balance',
          '/api/nanogpt/check-balance',
          { method: 'POST', headers },
        ),
        this.fetchWithProxyFallback(
          'https://nano-gpt.com/api/subscription/v1/usage',
          '/api/nanogpt/subscription/usage',
          { method: 'GET', headers },
        ),
      ])
    } catch {
      throw new NanoGptError('Could not reach NanoGPT to check credits. Check your internet.')
    }

    if (balanceResponse.status === 401 || subscriptionResponse.status === 401) {
      throw new NanoGptError(
        'NanoGPT rejected the API key. Check the saved key in Settings.',
        401,
      )
    }

    const balance = balanceResponse.ok
      ? asRecord(await balanceResponse.json().catch(() => null))
      : null
    const subscription = subscriptionResponse.ok
      ? asRecord(await subscriptionResponse.json().catch(() => null))
      : null

    if (!balance && !subscription) {
      throw new NanoGptError('NanoGPT could not return credit information right now.')
    }

    const limits = asRecord(subscription?.limits)
    const period = asRecord(subscription?.period)

    return {
      usdBalance: asNumber(balance?.usd_balance),
      nanoBalance: asNumber(balance?.nano_balance),
      subscriptionActive: subscription?.active === true,
      subscriptionState:
        typeof subscription?.state === 'string' ? subscription.state.trim() : '',
      weeklyTokens: parseUsageWindow(
        subscription,
        'weeklyInputTokens',
        asNumber(limits?.weeklyInputTokens),
      ),
      dailyTokens:
        parseUsageWindow(subscription, 'dailyInputTokens', asNumber(limits?.dailyInputTokens)) ??
        parseUsageWindow(subscription, 'daily', asNumber(limits?.daily)),
      dailyImages: parseUsageWindow(subscription, 'dailyImages', asNumber(limits?.dailyImages)),
      monthlyUsage: parseUsageWindow(subscription, 'monthly', asNumber(limits?.monthly)),
      currentPeriodEnd: asDateIso(period?.currentPeriodEnd),
      balanceUnavailable: balance === null,
      subscriptionUnavailable: subscription === null,
    }
  }

  async fetchRuntimeStats(modelId: string): Promise<NanoGptModelRuntimeStats> {
    const id = modelId.trim()
    if (id.length === 0) return EMPTY_RUNTIME_STATS
    const cached = this.runtimeCache.get(id)
    if (cached && !isRuntimeStatsEmpty(cached)) return cached

    const encoded = encodeURIComponent(id)
    try {
      const response = await this.fetchWithProxyFallback(
        `https://nano-gpt.com/api/models/${encoded}/providers`,
        `/api/nanogpt/models/${encoded}/providers`,
        {
          method: 'GET',
          headers: await this.authHeaders(false),
        },
      )
      if (!response.ok) return cached ?? EMPTY_RUNTIME_STATS
      const map = asRecord(await response.json().catch(() => null))
      if (!map) return cached ?? EMPTY_RUNTIME_STATS
      const stats = parseRuntimeStats(map)
      this.runtimeCache.set(id, stats)
      return stats
    } catch {
      return cached ?? EMPTY_RUNTIME_STATS
    }
  }

  async prefetchRuntimeStats(modelIds: Iterable<string>, maxConcurrent = 4): Promise<void> {
    const queue: string[] = []
    const seen = new Set<string>()
    for (const raw of modelIds) {
      const id = raw.trim()
      if (id.length === 0 || seen.has(id)) continue
      seen.add(id)
      const cached = this.runtimeCache.get(id)
      if (cached && !isRuntimeStatsEmpty(cached)) continue
      queue.push(id)
    }
    if (queue.length === 0) return

    let index = 0
    const worker = async (): Promise<void> => {
      while (index < queue.length) {
        const i = index++
        await this.fetchRuntimeStats(queue[i])
      }
    }

    const count = Math.min(Math.max(maxConcurrent, 1), 8, queue.length)
    await Promise.all(Array.from({ length: count }, () => worker()))
  }
}

export const nanogptCatalogService = new NanoGptCatalogService()
