export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/health') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return Response.json(
          { error: 'Method not allowed' },
          { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } },
        )
      }
      return Response.json(
        { ok: true },
        {
          headers: {
            'Cache-Control': 'no-store',
          },
        },
      )
    }

    if (url.pathname.startsWith('/api/')) {
      return Response.json(
        { error: 'Not found' },
        {
          status: 404,
          headers: {
            'Cache-Control': 'no-store',
          },
        },
      )
    }

    return env.ASSETS.fetch(request)
  },
} satisfies ExportedHandler<Env>
