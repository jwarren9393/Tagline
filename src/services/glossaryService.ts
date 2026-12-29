import { GLOSSARY_CATEGORIES, type GlossaryCategory } from '@/data/musicGlossary'
import { getSettings, resolveFastModel } from '@/db/taglineDb'
import { SystemPrompts } from '@/prompts/systemPrompts'
import { NanoGptClient, extractJsonObject } from '@/services/nanogptClient'

export interface GlossaryAiExplanation {
  term: string
  category?: GlossaryCategory
  meaning: string
  vibeCue: string
  deeperExplanation: string
  examples: string[]
  fetchedAt: string
}

const sessionCache = new Map<string, GlossaryAiExplanation>()

function cacheKey(term: string): string {
  return term.trim().toLowerCase()
}

export function getCachedGlossaryExplanation(term: string): GlossaryAiExplanation | null {
  return sessionCache.get(cacheKey(term)) ?? null
}

export function clearGlossaryCache(): void {
  sessionCache.clear()
}

function asCategory(raw: unknown): GlossaryCategory | undefined {
  if (typeof raw !== 'string') return undefined
  const lower = raw.trim().toLowerCase()
  return GLOSSARY_CATEGORIES.find((c) => c.toLowerCase() === lower)
}

function asExamples(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .slice(0, 3)
}

export class GlossaryService {
  private readonly client: NanoGptClient

  constructor(client: NanoGptClient = new NanoGptClient()) {
    this.client = client
  }

  async explainTerm(params: {
    term: string
    category?: GlossaryCategory
    localMeaning?: string
    model?: string
  }): Promise<GlossaryAiExplanation> {
    const cleanTerm = params.term.trim()
    if (!cleanTerm) {
      throw new Error('Enter a musical term to explain.')
    }

    const key = cacheKey(cleanTerm)
    const cached = sessionCache.get(key)
    if (cached) return cached

    const model =
      params.model && params.model.trim().length > 0
        ? params.model.trim()
        : resolveFastModel(await getSettings())

    const userLines = [
      `Term: ${cleanTerm}`,
      params.category ? `Category: ${params.category}` : '',
      params.localMeaning ? `Short local summary: ${params.localMeaning}` : '',
      'Give a plain-English deeper breakdown: how it sounds, when to use it in Suno Style prompts, and 1–2 well-known style examples.',
    ].filter(Boolean)

    const raw = await this.client.chat({
      system: SystemPrompts.glossaryExplainSystem(),
      user: userLines.join('\n'),
      temperature: 0.45,
      model,
    })

    let explanation: GlossaryAiExplanation
    try {
      const map = extractJsonObject(raw)
      const meaning =
        typeof map.meaning === 'string' && map.meaning.trim()
          ? map.meaning.trim()
          : params.localMeaning?.trim() || ''
      const vibeCue =
        typeof map.vibe_cue === 'string'
          ? map.vibe_cue.trim()
          : typeof map.vibeCue === 'string'
            ? map.vibeCue.trim()
            : ''
      const deeper =
        typeof map.deeper_explanation === 'string' && map.deeper_explanation.trim()
          ? map.deeper_explanation.trim()
          : typeof map.deeperExplanation === 'string' && map.deeperExplanation.trim()
            ? map.deeperExplanation.trim()
            : raw.trim()
      explanation = {
        term:
          typeof map.term === 'string' && map.term.trim() ? map.term.trim() : cleanTerm,
        category: asCategory(map.category) ?? params.category,
        meaning,
        vibeCue,
        deeperExplanation: deeper,
        examples: asExamples(map.examples),
        fetchedAt: new Date().toISOString(),
      }
    } catch {
      explanation = {
        term: cleanTerm,
        category: params.category,
        meaning: params.localMeaning?.trim() || '',
        vibeCue: '',
        deeperExplanation: raw.trim(),
        examples: [],
        fetchedAt: new Date().toISOString(),
      }
    }

    sessionCache.set(key, explanation)
    return explanation
  }
}
