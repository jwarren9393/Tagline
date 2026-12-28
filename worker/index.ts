const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
} as const

function jsonNoStore(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('Cache-Control', 'no-store')
  return Response.json(data, { ...init, headers })
}

async function proxyNanoGpt(
  request: Request,
  upstreamUrl: string,
  method: 'GET' | 'POST',
): Promise<Response> {
  if (request.method !== method) {
    return jsonNoStore(
      { error: 'Method not allowed' },
      { status: 405, headers: { Allow: method } },
    )
  }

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
