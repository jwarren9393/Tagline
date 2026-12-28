import { describe, expect, it, vi } from 'vitest'
import {
  NanoGptClient,
  NanoGptError,
  PipelineCancellationToken,
  PipelineCancelledError,
  extractJsonObject,
  type NanoGptSettingsAccessor,
} from '@/services/nanogptClient'

function makeSettings(overrides: Partial<NanoGptSettingsAccessor> = {}): NanoGptSettingsAccessor {
  return {
    getApiKey: async () => 'sk-test-key',
    getBaseUrl: async () => 'https://nano-gpt.com/api/subscription/v1',
    getModel: async () => 'openai/gpt-4o',
    ...overrides,
  }
}

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

describe('NanoGptClient', () => {
  it('streams SSE deltas and invokes onToken with accumulated text', async () => {
    const fetchMock = vi.fn(async () =>
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"world"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    )

    const tokens: string[] = []
    const client = new NanoGptClient({ settings: makeSettings(), fetchImpl: fetchMock })
    const result = await client.chat({
      system: 'sys',
      user: 'usr',
      onToken: (acc) => tokens.push(acc),
    })

    expect(result).toBe('Hello world')
    expect(tokens).toContain('Hello ')
    expect(tokens[tokens.length - 1]).toBe('Hello world')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to a non-stream request when SSE returns an empty buffer', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeSseResponse([': keep-alive\n\n', 'data: [DONE]\n\n']))
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ message: { content: 'Fallback answer' } }],
        }),
      )

    const client = new NanoGptClient({ settings: makeSettings(), fetchImpl: fetchMock })
    const result = await client.chat({
      system: 'sys',
      user: 'usr',
      onToken: () => {},
    })

    expect(result).toBe('Fallback answer')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('cancels requests via PipelineCancellationToken', async () => {
    const token = new PipelineCancellationToken()
    token.cancel()
    const fetchMock = vi.fn<typeof fetch>()
    const client = new NanoGptClient({ settings: makeSettings(), fetchImpl: fetchMock })

    await expect(
      client.chat({ system: 'sys', user: 'usr', cancelToken: token }),
    ).rejects.toBeInstanceOf(PipelineCancelledError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('throws NanoGptError when API key is missing or HTTP fails', async () => {
    const noKeyClient = new NanoGptClient({
      settings: makeSettings({ getApiKey: async () => null }),
    })
    await expect(noKeyClient.chat({ system: 's', user: 'u' })).rejects.toBeInstanceOf(NanoGptError)

    const errFetch = vi.fn(async () =>
      Response.json({ error: { message: 'Invalid key' } }, { status: 401 }),
    )
    const errClient = new NanoGptClient({ settings: makeSettings(), fetchImpl: errFetch })
    await expect(errClient.chat({ system: 's', user: 'u' })).rejects.toThrow('Invalid key')
  })

  it('extracts JSON objects from fenced or prose-wrapped output', () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ a: 1 })
    expect(extractJsonObject('Sure!\n```json\n{"style":"pop"}\n```')).toEqual({ style: 'pop' })
    expect(() => extractJsonObject('no json here')).toThrow(SyntaxError)
  })
})
