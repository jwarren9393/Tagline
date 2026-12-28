import { getApiKey, getActiveModel, getBaseUrl } from '@/db/taglineDb'

export class NanoGptError extends Error {
  readonly statusCode: number | null

  constructor(message: string, statusCode: number | null = null) {
    super(message)
    this.name = 'NanoGptError'
    this.statusCode = statusCode
  }
}

export class PipelineCancelledError extends Error {
  constructor(message = 'Generation stopped by user.') {
    super(message)
    this.name = 'PipelineCancelledError'
  }
}

export type CancelCallback = () => void

/**
 * Cooperative cancellation token for multi-pass NanoGPT requests.
 * Bridges cleanly to `AbortController` for `fetch()` calls.
 */
export class PipelineCancellationToken {
  private _isCancelled = false
  private _listeners = new Set<CancelCallback>()
  readonly controller = new AbortController()

  get isCancelled(): boolean {
    return this._isCancelled
  }

  get signal(): AbortSignal {
    return this.controller.signal
  }

  addListener(listener: CancelCallback): void {
    if (this._isCancelled) {
      listener()
      return
    }
    this._listeners.add(listener)
  }

  removeListener(listener: CancelCallback): void {
    this._listeners.delete(listener)
  }

  throwIfCancelled(): void {
    if (this._isCancelled) {
      throw new PipelineCancelledError()
    }
  }

  cancel(): void {
    if (this._isCancelled) return
    this._isCancelled = true
    this.controller.abort(new PipelineCancelledError())
    const copy = [...this._listeners]
    this._listeners.clear()
    for (const cb of copy) {
      cb()
    }
  }
}

export type TokenCallback = (accumulated: string) => void

export interface NanoGptSettingsAccessor {
  getApiKey(): Promise<string | null>
  getBaseUrl(): Promise<string>
  getModel(): Promise<string>
}

export const defaultSettingsAccessor: NanoGptSettingsAccessor = {
  getApiKey: () => getApiKey(),
  getBaseUrl: () => getBaseUrl(),
  getModel: () => getActiveModel(),
}

export interface ChatRequestOptions {
  system: string
  user: string
  temperature?: number
  maxTokens?: number
  model?: string
  onToken?: TokenCallback
  cancelToken?: PipelineCancellationToken
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof PipelineCancelledError ||
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  )
}

function extractErrorMessage(body: string): string | null {
  try {
    const decoded = JSON.parse(body) as unknown
    if (typeof decoded === 'object' && decoded !== null) {
      const record = decoded as Record<string, unknown>
      const err = record.error
      if (typeof err === 'string' && err.trim().length > 0) return err.trim()
      if (typeof err === 'object' && err !== null && 'message' in err) {
        const msg = (err as Record<string, unknown>).message
        if (typeof msg === 'string' && msg.trim().length > 0) return msg.trim()
      }
      if (typeof record.message === 'string' && record.message.trim().length > 0) {
        return record.message.trim()
      }
    }
  } catch {
    // ignore JSON parse errors
  }
  if (body.length > 200) return `${body.slice(0, 200)}…`
  return body.trim().length > 0 ? body.trim() : null
}

/**
 * OpenAI-compatible client for NanoGPT chat completions with `fetch()` +
 * `ReadableStream` SSE streaming, AbortController cancellation, and automatic
 * non-stream fallback on empty stream buffers.
 */
export class NanoGptClient {
  private readonly settings: NanoGptSettingsAccessor
  private readonly fetchImpl: typeof fetch

  constructor(
    options: {
      settings?: NanoGptSettingsAccessor
      fetchImpl?: typeof fetch
    } = {},
  ) {
    this.settings = options.settings ?? defaultSettingsAccessor
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  }

  async chat(options: ChatRequestOptions): Promise<string> {
    options.cancelToken?.throwIfCancelled()
    if (options.onToken) {
      return this.chatStream(options)
    }
    return this._chatOnce({ ...options, stream: false })
  }

  async chatStream(options: ChatRequestOptions): Promise<string> {
    const { system, user, temperature = 0.7, maxTokens, model, onToken, cancelToken } = options
    cancelToken?.throwIfCancelled()
    const apiKey = await this._requireApiKey()
    cancelToken?.throwIfCancelled()
    const baseUrl = (await this.settings.getBaseUrl()).replace(/\/+$/, '')
    const resolvedModel =
      model && model.trim().length > 0 ? model.trim() : await this.settings.getModel()
    cancelToken?.throwIfCancelled()

    const body: Record<string, unknown> = {
      model: resolvedModel,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature,
      stream: true,
    }
    if (maxTokens !== undefined) body.max_tokens = maxTokens

    let response: Response
    try {
      response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(body),
        signal: cancelToken?.signal,
      })
    } catch (err) {
      if (cancelToken?.isCancelled || isAbortError(err)) {
        throw new PipelineCancelledError()
      }
      throw new NanoGptError('Could not reach NanoGPT. Check your internet connection.')
    }

    if (!response.ok) {
      const errBody = await response.text()
      throw new NanoGptError(
        extractErrorMessage(errBody) ?? `Request failed (${response.status})`,
        response.status,
      )
    }

    if (!response.body) {
      return this._chatOnce({ ...options, model: resolvedModel, stream: false })
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let accumulated = ''
    let lineCarry = ''
    let sawDone = false

    try {
      while (!sawDone) {
        if (cancelToken?.isCancelled) {
          await reader.cancel()
          throw new PipelineCancelledError()
        }
        const { value, done } = await reader.read()
        if (done) break
        if (cancelToken?.isCancelled) {
          await reader.cancel()
          throw new PipelineCancelledError()
        }
        lineCarry += decoder.decode(value, { stream: true })
        const lines = lineCarry.split('\n')
        lineCarry = lines.pop() ?? ''

        for (const rawLine of lines) {
          const line = rawLine.trimEnd()
          if (line.length === 0 || line.startsWith(':') || !line.startsWith('data:')) {
            continue
          }
          const data = line.slice(5).trimStart()
          if (data === '[DONE]') {
            onToken?.(accumulated)
            sawDone = true
            break
          }

          try {
            const decoded = JSON.parse(data) as Record<string, unknown>
            const choices = decoded.choices
            if (!Array.isArray(choices) || choices.length === 0) continue
            const first = choices[0] as Record<string, unknown>
            const delta = first.delta as Record<string, unknown> | undefined
            const content = typeof delta?.content === 'string' ? delta.content : null
            if (content && content.length > 0) {
              accumulated += content
              if (!cancelToken?.isCancelled) {
                onToken?.(accumulated)
              }
            }
            const message = first.message as Record<string, unknown> | undefined
            const msgContent = typeof message?.content === 'string' ? message.content : null
            if (msgContent && msgContent.length > 0 && accumulated.length === 0) {
              accumulated += msgContent
              if (!cancelToken?.isCancelled) {
                onToken?.(accumulated)
              }
            }
          } catch {
            // ignore malformed SSE chunks
          }
        }
      }
    } catch (err) {
      if (cancelToken?.isCancelled || isAbortError(err)) {
        throw new PipelineCancelledError()
      }
      throw err
    } finally {
      reader.releaseLock()
    }

    cancelToken?.throwIfCancelled()
    const trimmed = accumulated.trim()
    if (trimmed.length === 0) {
      // Automatic non-stream fallback when a provider returns an empty stream buffer.
      return this._chatOnce({ ...options, model: resolvedModel, stream: false })
    }
    return trimmed
  }

  private async _chatOnce(options: ChatRequestOptions & { stream: boolean }): Promise<string> {
    const { system, user, temperature = 0.7, maxTokens, model, stream, cancelToken } = options
    cancelToken?.throwIfCancelled()
    const apiKey = await this._requireApiKey()
    cancelToken?.throwIfCancelled()
    const baseUrl = (await this.settings.getBaseUrl()).replace(/\/+$/, '')
    const resolvedModel =
      model && model.trim().length > 0 ? model.trim() : await this.settings.getModel()
    cancelToken?.throwIfCancelled()

    const body: Record<string, unknown> = {
      model: resolvedModel,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature,
      stream,
    }
    if (maxTokens !== undefined) body.max_tokens = maxTokens

    let response: Response
    try {
      response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: cancelToken?.signal,
      })
    } catch (err) {
      if (cancelToken?.isCancelled || isAbortError(err)) {
        throw new PipelineCancelledError()
      }
      throw new NanoGptError('Could not reach NanoGPT. Check your internet connection.')
    }

    cancelToken?.throwIfCancelled()
    const text = await response.text()
    if (!response.ok) {
      throw new NanoGptError(
        extractErrorMessage(text) ?? `Request failed (${response.status})`,
        response.status,
      )
    }

    let decoded: Record<string, unknown>
    try {
      decoded = JSON.parse(text) as Record<string, unknown>
    } catch {
      throw new NanoGptError('Invalid JSON response from NanoGPT')
    }

    const choices = decoded.choices
    if (!Array.isArray(choices) || choices.length === 0) {
      throw new NanoGptError('Empty response from NanoGPT')
    }
    const first = choices[0] as Record<string, unknown>
    const message = first.message as Record<string, unknown> | undefined
    const content = typeof message?.content === 'string' ? message.content.trim() : ''
    if (content.length === 0) {
      throw new NanoGptError('Model returned empty content')
    }
    return content
  }

  private async _requireApiKey(): Promise<string> {
    const apiKey = await this.settings.getApiKey()
    if (!apiKey || apiKey.trim().length === 0) {
      throw new NanoGptError('API key not set. Add your NanoGPT key in Settings.')
    }
    return apiKey.trim()
  }
}

/**
 * Best-effort JSON object extraction from model output (handles fences / prose).
 */
export function extractJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim()
  try {
    const decoded = JSON.parse(trimmed) as unknown
    if (typeof decoded === 'object' && decoded !== null && !Array.isArray(decoded)) {
      return decoded as Record<string, unknown>
    }
  } catch {
    // fall through to brace slice
  }

  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start >= 0 && end > start) {
    const slice = trimmed.slice(start, end + 1)
    const decoded = JSON.parse(slice) as unknown
    if (typeof decoded === 'object' && decoded !== null && !Array.isArray(decoded)) {
      return decoded as Record<string, unknown>
    }
  }
  throw new SyntaxError('Could not parse JSON from model output')
}
