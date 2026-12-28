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
})
