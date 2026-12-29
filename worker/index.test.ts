import { describe, expect, it, vi } from 'vitest'
import worker from './index'

function createMockEnv(
  assetResponse = new Response('<html>ok</html>', { status: 200 }),
  extras: Partial<Env> = {},
) {
  const fetchSpy = vi.fn(async () => assetResponse)
  const env = {
    ASSETS: {
      fetch: fetchSpy,
    },
    ...extras,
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

  it('proxies GET /api/dna/musicbrainz with custom User-Agent and no-store', async () => {
    const { env } = createMockEnv()
    const badMethod = await worker.fetch(
      new Request('https://tagline.example/api/dna/musicbrainz?artist=Test', { method: 'POST' }),
      env,
    )
    expect(badMethod.status).toBe(405)
    expect(badMethod.headers.get('Cache-Control')).toBe('no-store')

    const missingParam = await worker.fetch(
      new Request('https://tagline.example/api/dna/musicbrainz'),
      env,
    )
    expect(missingParam.status).toBe(400)
    expect(missingParam.headers.get('Cache-Control')).toBe('no-store')

    const upstreamSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ artists: [{ name: 'Phoebe Bridgers', tags: [] }] }))

    try {
      const res = await worker.fetch(
        new Request('https://tagline.example/api/dna/musicbrainz?artist=Phoebe+Bridgers'),
        env,
      )
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      await expect(res.json()).resolves.toEqual({
        artists: [{ name: 'Phoebe Bridgers', tags: [] }],
      })

      const [calledUrl, calledInit] = upstreamSpy.mock.calls[0] ?? []
      expect(String(calledUrl)).toMatch(/^https:\/\/musicbrainz\.org\/ws\/2\/artist\?/)
      expect(String(calledUrl)).toContain('query=artist%3APhoebe+Bridgers')
      const headers = new Headers(calledInit?.headers)
      expect(headers.get('User-Agent')).toBe(
        'Tagline/1.0 (https://github.com/jwarren9393/Tagline)',
      )
    } finally {
      upstreamSpy.mockRestore()
    }
  })

  it('proxies GET /api/dna/deezer for search and track detail lookups with error handling', async () => {
    const { env } = createMockEnv()
    const missing = await worker.fetch(new Request('https://tagline.example/api/dna/deezer'), env)
    expect(missing.status).toBe(400)
    expect(missing.headers.get('Cache-Control')).toBe('no-store')

    const badId = await worker.fetch(
      new Request('https://tagline.example/api/dna/deezer?id=not-a-number'),
      env,
    )
    expect(badId.status).toBe(400)
    expect(badId.headers.get('Cache-Control')).toBe('no-store')

    const upstreamSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ data: [{ id: 103, title: 'Motion Sickness' }] }))
      .mockResolvedValueOnce(Response.json({ id: 103, bpm: 108, duration: 229, gain: -7.4 }))
      .mockRejectedValueOnce(new Error('network down'))

    try {
      const searchRes = await worker.fetch(
        new Request('https://tagline.example/api/dna/deezer?q=Phoebe+Motion+Sickness&limit=12'),
        env,
      )
      expect(searchRes.status).toBe(200)
      expect(searchRes.headers.get('Cache-Control')).toBe('no-store')
      expect(String(upstreamSpy.mock.calls[0]?.[0])).toBe(
        'https://api.deezer.com/search/track?q=Phoebe+Motion+Sickness&limit=12',
      )

      const detailRes = await worker.fetch(
        new Request('https://tagline.example/api/dna/deezer?id=103'),
        env,
      )
      expect(detailRes.status).toBe(200)
      expect(detailRes.headers.get('Cache-Control')).toBe('no-store')
      await expect(detailRes.json()).resolves.toEqual({
        id: 103,
        bpm: 108,
        duration: 229,
        gain: -7.4,
      })
      expect(String(upstreamSpy.mock.calls[1]?.[0])).toBe('https://api.deezer.com/track/103')

      const errRes = await worker.fetch(
        new Request('https://tagline.example/api/dna/deezer?id=999'),
        env,
      )
      expect(errRes.status).toBe(502)
      expect(errRes.headers.get('Cache-Control')).toBe('no-store')
      await expect(errRes.json()).resolves.toEqual({ error: 'Upstream Deezer request failed' })
    } finally {
      upstreamSpy.mockRestore()
    }
  })

  it('skips GET /api/dna/genius cleanly when GENIUS_API_TOKEN is unset and forwards when set', async () => {
    const { env: envWithoutToken } = createMockEnv()
    const skipRes = await worker.fetch(
      new Request('https://tagline.example/api/dna/genius?q=Motion+Sickness'),
      envWithoutToken,
    )
    expect(skipRes.status).toBe(200)
    expect(skipRes.headers.get('Cache-Control')).toBe('no-store')
    await expect(skipRes.json()).resolves.toEqual({
      skipped: true,
      reason: 'GENIUS_API_TOKEN not configured',
    })

    const { env: envWithToken } = createMockEnv(undefined, {
      GENIUS_API_TOKEN: 'genius-secret-token',
    })
    const upstreamSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ response: { hits: [] } }))

    try {
      const res = await worker.fetch(
        new Request('https://tagline.example/api/dna/genius?q=Motion+Sickness'),
        envWithToken,
      )
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      await expect(res.json()).resolves.toEqual({ response: { hits: [] } })

      const [calledUrl, calledInit] = upstreamSpy.mock.calls[0] ?? []
      expect(String(calledUrl)).toBe('https://api.genius.com/search?q=Motion+Sickness')
      const headers = new Headers(calledInit?.headers)
      expect(headers.get('Authorization')).toBe('Bearer genius-secret-token')
    } finally {
      upstreamSpy.mockRestore()
    }
  })

  it('proxies GET /api/rhymes with no-store, deduplicates lists, and handles errors', async () => {
    const { env } = createMockEnv()

    const wrongMethod = await worker.fetch(
      new Request('https://tagline.example/api/rhymes?word=same', { method: 'POST' }),
      env,
    )
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('Cache-Control')).toBe('no-store')

    const missingWord = await worker.fetch(
      new Request('https://tagline.example/api/rhymes'),
      env,
    )
    expect(missingWord.status).toBe(400)
    expect(missingWord.headers.get('Cache-Control')).toBe('no-store')

    const upstreamSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json([{ word: 'name' }, { word: 'flame' }, { word: 'same' }, { word: 'name' }]),
      )
      .mockResolvedValueOnce(
        Response.json([{ word: 'flame' }, { word: 'rain' }, { word: 'pain' }, { word: 'rain' }]),
      )

    try {
      const res = await worker.fetch(
        new Request('https://tagline.example/api/rhymes?word=Same'),
        env,
      )
      expect(res.status).toBe(200)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      await expect(res.json()).resolves.toEqual({
        word: 'same',
        perfectRhymes: ['name', 'flame'],
        slantRhymes: ['rain', 'pain'],
      })
      expect(String(upstreamSpy.mock.calls[0]?.[0])).toBe(
        'https://api.datamuse.com/words?rel_rhy=same&max=24',
      )
      expect(String(upstreamSpy.mock.calls[1]?.[0])).toBe(
        'https://api.datamuse.com/words?rel_nry=same&max=24',
      )
    } finally {
      upstreamSpy.mockRestore()
    }

    const failSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))

    try {
      const errRes = await worker.fetch(
        new Request('https://tagline.example/api/rhymes?word=comfort'),
        env,
      )
      expect(errRes.status).toBe(502)
      expect(errRes.headers.get('Cache-Control')).toBe('no-store')
      await expect(errRes.json()).resolves.toEqual({ error: 'Upstream rhyme lookup failed' })
    } finally {
      failSpy.mockRestore()
    }
  })
})
