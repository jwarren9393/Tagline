import { describe, expect, it, vi } from 'vitest'
import { NanoGptCatalogService } from '@/services/nanogptCatalogService'
import { formatUptimeBadge, parseRuntimeStats } from '@/types/nanogptCatalog'
import type { NanoGptSettingsAccessor } from '@/services/nanogptClient'

const testSettings: NanoGptSettingsAccessor = {
  getApiKey: async () => 'sk-test-key',
  getBaseUrl: async () => 'https://nano-gpt.com/api/subscription/v1',
  getModel: async () => 'openai/gpt-4o',
}

describe('NanoGptCatalogService', () => {
  it('loads, deduplicates, and sorts models by provider order', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        data: [
          { id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4', owned_by: 'anthropic', context_length: 200000 },
          { id: 'openai/gpt-4o', name: 'GPT-4o', owned_by: 'openai', context_length: 128000 },
          { id: 'openai/gpt-4o', name: 'Duplicate', owned_by: 'openai' },
          { id: 'acme/custom-1', name: 'Custom 1', owned_by: 'acme', category: 'text' },
        ],
      }),
    )

    const svc = new NanoGptCatalogService({ settings: testSettings, fetchImpl: fetchMock })
    const models = await svc.listModels()
    expect(models).toHaveLength(3)
    expect(models.map((m) => m.id)).toEqual([
      'openai/gpt-4o',
      'anthropic/claude-sonnet-4',
      'acme/custom-1',
    ])
  })

  it('fetches credits and falls back to /api/nanogpt/* on CORS/network failure', async () => {
    const calls: string[] = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.startsWith('https://nano-gpt.com/')) {
        throw new TypeError('CORS blocked')
      }
      if (url === '/api/nanogpt/check-balance') {
        return Response.json({ usd_balance: 12.5, nano_balance: 3.25 })
      }
      if (url === '/api/nanogpt/subscription/usage') {
        return Response.json({
          active: true,
          state: 'active',
          limits: { weeklyInputTokens: 100000 },
          usage: { weeklyInputTokens: { used: 25000, remaining: 75000, limit: 100000 } },
        })
      }
      return new Response('not found', { status: 404 })
    })

    const svc = new NanoGptCatalogService({ settings: testSettings, fetchImpl: fetchMock })
    const credits = await svc.getCredits()
    expect(credits.usdBalance).toBe(12.5)
    expect(credits.subscriptionActive).toBe(true)
    expect(credits.weeklyTokens?.used).toBe(25000)
    expect(calls).toContain('/api/nanogpt/check-balance')
    expect(calls).toContain('/api/nanogpt/subscription/usage')
  })

  it('session-caches runtime stats per model id', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        providers: [
          { tokensPerSecond: 85, ttftMs: 420, uptime: 0.99 },
          { tokensPerSecond: 110, ttftMs: 310, uptime: 0.98 },
        ],
      }),
    )

    const svc = new NanoGptCatalogService({ settings: testSettings, fetchImpl: fetchMock })
    const first = await svc.fetchRuntimeStats('openai/gpt-4o')
    const second = await svc.fetchRuntimeStats('openai/gpt-4o')

    expect(first.tokensPerSecond).toBe(110)
    expect(first.ttftMs).toBe(310)
    expect(first.uptimePercent).toBe(99)
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('normalizes top-level and provider uptime fields and formats uptime badges', () => {
    expect(parseRuntimeStats({ uptime: 0.99 }).uptimePercent).toBe(99)
    expect(parseRuntimeStats({ uptime_percent: 85 }).uptimePercent).toBe(85)
    expect(parseRuntimeStats({ providers: [{ uptime: 0 }] }).uptimePercent).toBe(0)
    expect(parseRuntimeStats({ providers: [{ tokensPerSecond: 90 }] }).uptimePercent).toBeNull()

    expect(formatUptimeBadge(100)).toEqual({
      label: '100% up',
      status: 'healthy',
      percent: 100,
    })
    expect(formatUptimeBadge(85)).toEqual({
      label: '85% up',
      status: 'degraded',
      percent: 85,
    })
    expect(formatUptimeBadge(0)).toEqual({
      label: '0% down',
      status: 'down',
      percent: 0,
    })
    expect(formatUptimeBadge(null)).toBeNull()
  })
})
