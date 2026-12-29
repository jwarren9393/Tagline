const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
} as const

const DNA_USER_AGENT = 'Tagline/1.0 (https://github.com/jwarren9393/Tagline)'

function jsonNoStore(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('Cache-Control', 'no-store')
  return Response.json(data, { ...init, headers })
}

function rejectWrongMethod(request: Request, allowed: 'GET' | 'POST'): Response | null {
  if (request.method === allowed) return null
  return jsonNoStore(
    { error: 'Method not allowed' },
    { status: 405, headers: { Allow: allowed } },
  )
}

function escapeLucene(input: string): string {
  return input.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1')
}

async function proxyJsonGet(
  upstreamUrl: string,
  headers: Headers,
  errorLabel: string,
): Promise<Response> {
  try {
    const upstream = await fetch(upstreamUrl, { method: 'GET', headers })
    const body = await upstream.text()
    return new Response(body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json',
        ...NO_STORE_HEADERS,
      },
    })
  } catch {
    return jsonNoStore({ error: errorLabel }, { status: 502 })
  }
}

async function proxyNanoGpt(
  request: Request,
  upstreamUrl: string,
  method: 'GET' | 'POST',
): Promise<Response> {
  const wrong = rejectWrongMethod(request, method)
  if (wrong) return wrong

  // Forward caller-supplied auth headers statelessly — never log or persist API keys.
  const headers = new Headers({ Accept: 'application/json' })
  const auth = request.headers.get('Authorization')
  const xApiKey = request.headers.get('x-api-key')
  if (auth) headers.set('Authorization', auth)
  if (xApiKey) headers.set('x-api-key', xApiKey)

  try {
    const upstream = await fetch(upstreamUrl, { method, headers })
    const body = await upstream.text()
    return new Response(body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json',
        ...NO_STORE_HEADERS,
      },
    })
  } catch {
    return jsonNoStore({ error: 'Upstream NanoGPT request failed' }, { status: 502 })
  }
}

function buildDnaQuery(url: URL): string {
  const direct = url.searchParams.get('q')?.trim()
  if (direct) return direct
  const artist = url.searchParams.get('artist')?.trim() ?? ''
  const song = url.searchParams.get('song')?.trim() ?? ''
  return [artist, song].filter(Boolean).join(' ').trim()
}

async function handleMusicBrainz(request: Request, url: URL): Promise<Response> {
  const wrong = rejectWrongMethod(request, 'GET')
  if (wrong) return wrong

  const artist = url.searchParams.get('artist')?.trim() ?? ''
  if (!artist) {
    return jsonNoStore({ error: 'Missing artist query parameter' }, { status: 400 })
  }

  const upstream = new URL('https://musicbrainz.org/ws/2/artist')
  upstream.searchParams.set('query', `artist:${escapeLucene(artist)}`)
  upstream.searchParams.set('fmt', 'json')
  upstream.searchParams.set('limit', '1')

  const headers = new Headers({
    Accept: 'application/json',
    'User-Agent': DNA_USER_AGENT,
  })
  return proxyJsonGet(upstream.toString(), headers, 'Upstream MusicBrainz request failed')
}

async function handleDeezer(request: Request, url: URL): Promise<Response> {
  const wrong = rejectWrongMethod(request, 'GET')
  if (wrong) return wrong

  const headers = new Headers({
    Accept: 'application/json',
    'User-Agent': DNA_USER_AGENT,
  })

  const id = url.searchParams.get('id')?.trim()
  if (id) {
    if (!/^\d+$/.test(id)) {
      return jsonNoStore({ error: 'Invalid Deezer track id' }, { status: 400 })
    }
    const upstream = new URL(`https://api.deezer.com/track/${encodeURIComponent(id)}`)
    return proxyJsonGet(upstream.toString(), headers, 'Upstream Deezer request failed')
  }

  const query = buildDnaQuery(url)
  if (!query) {
    return jsonNoStore({ error: 'Missing q (or artist/song) query parameter' }, { status: 400 })
  }

  const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '12', 10)
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 25) : 12

  const upstream = new URL('https://api.deezer.com/search/track')
  upstream.searchParams.set('q', query)
  upstream.searchParams.set('limit', String(limit))

  return proxyJsonGet(upstream.toString(), headers, 'Upstream Deezer request failed')
}

async function handleGenius(request: Request, url: URL, env: Env): Promise<Response> {
  const wrong = rejectWrongMethod(request, 'GET')
  if (wrong) return wrong

  const token = env.GENIUS_API_TOKEN?.trim()
  if (!token) {
    return jsonNoStore({
      skipped: true,
      reason: 'GENIUS_API_TOKEN not configured',
    })
  }

  const query = buildDnaQuery(url)
  if (!query) {
    return jsonNoStore({ error: 'Missing q (or artist/song) query parameter' }, { status: 400 })
  }

  const upstream = new URL('https://api.genius.com/search')
  upstream.searchParams.set('q', query)

  // Never log or persist GENIUS_API_TOKEN.
  const headers = new Headers({
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    'User-Agent': DNA_USER_AGENT,
  })
  return proxyJsonGet(upstream.toString(), headers, 'Upstream Genius request failed')
}

function extractDatamuseWords(payload: unknown, excludeWord: string): string[] {
  if (!Array.isArray(payload)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of payload) {
    if (!item || typeof item !== 'object') continue
    const raw = (item as { word?: unknown }).word
    if (typeof raw !== 'string') continue
    const word = raw.trim().toLowerCase()
    if (!word || word === excludeWord || seen.has(word)) continue
    seen.add(word)
    out.push(word)
  }
  return out
}

async function handleRhymes(request: Request, url: URL): Promise<Response> {
  const wrong = rejectWrongMethod(request, 'GET')
  if (wrong) return wrong

  const rawWord = url.searchParams.get('word') ?? ''
  const word = rawWord.trim().toLowerCase().replace(/[^a-z'-]/g, '')
  if (!word) {
    return jsonNoStore({ error: 'Missing word query parameter' }, { status: 400 })
  }

  const perfectUrl = new URL('https://api.datamuse.com/words')
  perfectUrl.searchParams.set('rel_rhy', word)
  perfectUrl.searchParams.set('max', '24')

  const slantUrl = new URL('https://api.datamuse.com/words')
  slantUrl.searchParams.set('rel_nry', word)
  slantUrl.searchParams.set('max', '24')

  const headers = new Headers({
    Accept: 'application/json',
  })

  try {
    const fetchInit: RequestInit = {
      method: 'GET',
      headers,
      ...(typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? { signal: AbortSignal.timeout(6000) }
        : {}),
    }
    const [perfectRes, slantRes] = await Promise.all([
      fetch(perfectUrl.toString(), fetchInit),
      fetch(slantUrl.toString(), fetchInit),
    ])

    if (!perfectRes.ok && !slantRes.ok) {
      const rateLimited = perfectRes.status === 429 || slantRes.status === 429
      return jsonNoStore(
        {
          error: rateLimited
            ? 'Rhyme service rate limit reached'
            : 'Upstream rhyme lookup failed',
          upstreamStatus: perfectRes.status || slantRes.status,
        },
        { status: rateLimited ? 429 : 502 },
      )
    }

    const [perfectPayload, slantPayload] = await Promise.all([
      perfectRes.ok ? perfectRes.json().catch(() => []) : Promise.resolve([]),
      slantRes.ok ? slantRes.json().catch(() => []) : Promise.resolve([]),
    ])

    const perfectRhymes = extractDatamuseWords(perfectPayload, word)
    const perfectSet = new Set(perfectRhymes)
    const slantRhymes = extractDatamuseWords(slantPayload, word).filter((w) => !perfectSet.has(w))

    return jsonNoStore({
      word,
      perfectRhymes,
      slantRhymes,
    })
  } catch {
    return jsonNoStore({ error: 'Upstream rhyme lookup failed' }, { status: 502 })
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/health') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return jsonNoStore(
          { error: 'Method not allowed' },
          { status: 405, headers: { Allow: 'GET, HEAD' } },
        )
      }
      return jsonNoStore({ ok: true })
    }

    if (url.pathname === '/api/rhymes') {
      return handleRhymes(request, url)
    }

    if (url.pathname === '/api/dna/musicbrainz') {
      return handleMusicBrainz(request, url)
    }

    if (url.pathname === '/api/dna/deezer') {
      return handleDeezer(request, url)
    }

    if (url.pathname === '/api/dna/genius') {
      return handleGenius(request, url, env)
    }

    if (url.pathname === '/api/nanogpt/check-balance') {
      return proxyNanoGpt(request, 'https://nano-gpt.com/api/check-balance', 'POST')
    }

    if (url.pathname === '/api/nanogpt/subscription/usage') {
      return proxyNanoGpt(request, 'https://nano-gpt.com/api/subscription/v1/usage', 'GET')
    }

    const providersMatch = /^\/api\/nanogpt\/models\/(.+)\/providers$/.exec(url.pathname)
    if (providersMatch) {
      let decodedId = providersMatch[1]
      try {
        decodedId = decodeURIComponent(providersMatch[1])
      } catch {
        // leave raw if malformed percent-encoding
      }
      const encodedId = encodeURIComponent(decodedId)
      return proxyNanoGpt(
        request,
        `https://nano-gpt.com/api/models/${encodedId}/providers`,
        'GET',
      )
    }

    if (url.pathname.startsWith('/api/')) {
      return jsonNoStore({ error: 'Not found' }, { status: 404 })
    }

    return env.ASSETS.fetch(request)
  },
} satisfies ExportedHandler<Env>
