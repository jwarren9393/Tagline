import { describe, expect, it, vi } from 'vitest'
import worker from './index'

function createMockEnv(assetResponse = new Response('<html>ok</html>', { status: 200 })) {
  const fetchSpy = vi.fn(async () => assetResponse)
  const env = {
    ASSETS: {
      fetch: fetchSpy,
    },
  } as unknown as Env
  return { env, fetchSpy }
}

describe('Tagline Worker', () => {
  it('returns { ok: true } for GET /api/health', async () => {
    const { env, fetchSpy } = createMockEnv()
    const res = await worker.fetch(new Request('https://tagline.example/api/health'), env)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await expect(res.json()).resolves.toEqual({ ok: true })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects non-GET methods on /api/health', async () => {
    const { env } = createMockEnv()
    const res = await worker.fetch(
      new Request('https://tagline.example/api/health', { method: 'POST' }),
      env,
    )
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET, HEAD')
  })

  it('returns 404 JSON for unknown /api/* paths', async () => {
    const { env, fetchSpy } = createMockEnv()
    const res = await worker.fetch(new Request('https://tagline.example/api/unknown'), env)
    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ error: 'Not found' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('forwards non-API routes to env.ASSETS', async () => {
    const { env, fetchSpy } = createMockEnv()
    const req = new Request('https://tagline.example/')
    const res = await worker.fetch(req, env)
    expect(res.status).toBe(200)
    expect(fetchSpy).toHaveBeenCalledWith(req)
  })

  it('proxies POST /api/nanogpt/check-balance with Authorization and no-store', async () => {
    const { env } = createMockEnv()
    const upstreamSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ usd_balance: 5.25 }))

    try {
      const res = await worker.fetch(
        new Request('https://tagline.example/api/nanogpt/check-balance', {
          method: 'POST',
          headers: { Authorization: 'Bearer sk-abc' },
        }),
        env,
      )
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      await expect(res.json()).resolves.toEqual({ usd_balance: 5.25 })
      expect(upstreamSpy).toHaveBeenCalledWith(
        'https://nano-gpt.com/api/check-balance',
        expect.objectContaining({ method: 'POST' }),
      )
      const calledInit = upstreamSpy.mock.calls[0]?.[1]
      const calledHeaders = new Headers(calledInit?.headers)
      expect(calledHeaders.get('Authorization')).toBe('Bearer sk-abc')
    } finally {
      upstreamSpy.mockRestore()
    }
  })

  it('proxies GET /api/nanogpt/subscription/usage and rejects wrong methods', async () => {
    const { env } = createMockEnv()
    const wrongMethod = await worker.fetch(
      new Request('https://tagline.example/api/nanogpt/subscription/usage', { method: 'POST' }),
      env,
    )
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('Cache-Control')).toBe('no-store')

    const upstreamSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ active: true }))

    try {
      const res = await worker.fetch(
        new Request('https://tagline.example/api/nanogpt/subscription/usage', {
          method: 'GET',
          headers: { Authorization: 'Bearer sk-abc' },
        }),
        env,
      )
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      await expect(res.json()).resolves.toEqual({ active: true })
    } finally {
      upstreamSpy.mockRestore()
    }
  })

  it('proxies GET /api/nanogpt/models/:id/providers for encoded and unencoded slashed IDs', async () => {
    const { env } = createMockEnv()
    const upstreamSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ providers: [] }))

    try {
      const encodedRes = await worker.fetch(
        new Request('https://tagline.example/api/nanogpt/models/openai%2Fgpt-4o/providers'),
        env,
      )
      expect(encodedRes.status).toBe(200)
      expect(encodedRes.headers.get('Cache-Control')).toBe('no-store')
      expect(upstreamSpy).toHaveBeenNthCalledWith(
        1,
        'https://nano-gpt.com/api/models/openai%2Fgpt-4o/providers',
        expect.objectContaining({ method: 'GET' }),
      )

      const slashedRes = await worker.fetch(
        new Request('https://tagline.example/api/nanogpt/models/openai/gpt-4o/providers'),
        env,
      )
      expect(slashedRes.status).toBe(200)
      expect(slashedRes.headers.get('Cache-Control')).toBe('no-store')
      expect(upstreamSpy).toHaveBeenNthCalledWith(
        2,
        'https://nano-gpt.com/api/models/openai%2Fgpt-4o/providers',
        expect.objectContaining({ method: 'GET' }),
      )
    } finally {
      upstreamSpy.mockRestore()
    }
  })
})
