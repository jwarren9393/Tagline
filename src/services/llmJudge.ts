import { SystemPrompts } from '@/prompts/systemPrompts'
import type { GenerationResult, LlmJudgeSummary } from '@/types/tagline'
import { NanoGptClient, extractJsonObject } from '@/services/nanogptClient'

export interface LlmJudgeResult extends LlmJudgeSummary {
  readonly label: string
  toDisplayNotes(): string
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((e) => String(e).trim()).filter((s) => s.length > 0)
}

/**
 * Normalizes AI Review list items (strengths / suggestions).
 * Handles both structured arrays and legacy `;`-delimited strings
 * (including `.;` artifacts from joined sentences).
 */
export function normalizeJudgeItems(
  items: readonly string[] | string | null | undefined,
): string[] {
  if (!items) return []
  const rawList = Array.isArray(items) ? items : [items]
  const out: string[] = []
  for (const entry of rawList) {
    if (typeof entry !== 'string') continue
    const parts = entry
      .split(/\s*;+\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    out.push(...parts)
  }
  return out
}

/**
 * Builds a structured Refine prompt combining optional user instructions
 * with selected AI Review suggestions.
 */
export function buildJudgeRefineMessage(
  selectedFixes: readonly string[],
  userMessage?: string,
): string {
  const cleanFixes = selectedFixes.map((s) => s.trim()).filter(Boolean)
  const trimmedUser = userMessage?.trim() ?? ''
  if (cleanFixes.length === 0) return trimmedUser

  const bullets = cleanFixes.map((fix, i) => `${i + 1}. ${fix}`).join('\n')
  const critiqueBlock = `Apply these AI Review suggestions while preserving the song's voice, structure, and what already works:\n${bullets}`
  return trimmedUser ? `${trimmedUser}\n\n${critiqueBlock}` : critiqueBlock
}

export function formatJudgeDisplayNotes(result: LlmJudgeSummary): string {
  const pct = result.maxScore === 0 ? 0 : Math.round((result.score / result.maxScore) * 100)
  const lines = [`AI Review ${pct}%`, result.summary]
  const strengths = normalizeJudgeItems(result.strengths)
  const fixes = normalizeJudgeItems(result.fixes)
  if (strengths.length > 0) {
    lines.push('Strengths:')
    for (const s of strengths) lines.push(`- ${s}`)
  }
  if (fixes.length > 0) {
    lines.push('Suggestions:')
    for (const f of fixes) lines.push(`- ${f}`)
  }
  return lines.join('\n').trim()
}

export function createLlmJudgeResult(summary: LlmJudgeSummary): LlmJudgeResult {
  const pct = summary.maxScore === 0 ? 0 : Math.round((summary.score / summary.maxScore) * 100)
  return {
    ...summary,
    label: `AI Review ${pct}%`,
    toDisplayNotes: () => formatJudgeDisplayNotes(summary),
  }
}

/**
 * Unified AI Review pass focused on rhyme feel & flow, cliché / AI-slop
 * detection, hook strength & emotional punch, and actionable rewrite
 * suggestions. Exact syllable math and character counts are handled locally.
 */
export class LlmJudge {
  private readonly client: NanoGptClient

  constructor(client: NanoGptClient = new NanoGptClient()) {
    this.client = client
  }

  async judge(params: {
    result: GenerationResult
    localEvalLabel?: string
    model?: string
  }): Promise<LlmJudgeResult> {
    const { result, model } = params
    const raw = await this.client.chat({
      system: SystemPrompts.llmJudgeSystem(),
      user: `TITLE: ${result.title.trim() || '(Untitled)'}

STYLE:
${result.stylePrompt}

EXCLUDE:
${result.excludeStyles}

LYRICS:
${result.lyrics}`,
      temperature: 0.3,
      model,
    })

    const ranAt = new Date().toISOString()
    try {
      const map = extractJsonObject(raw)
      const score = typeof map.score === 'number' ? Math.round(map.score) : Number(map.score ?? 0)
      const maxScore =
        typeof map.max_score === 'number' ? Math.round(map.max_score) : Number(map.max_score ?? 100)
      const summaryText =
        typeof map.summary === 'string' && map.summary.trim().length > 0
          ? map.summary.trim()
          : raw.trim()
      return createLlmJudgeResult({
        score: Number.isFinite(score) ? score : 0,
        maxScore: Number.isFinite(maxScore) && maxScore > 0 ? maxScore : 100,
        summary: summaryText,
        strengths: normalizeJudgeItems(stringList(map.strengths)),
        fixes: normalizeJudgeItems(stringList(map.fixes)),
        ranAt,
      })
    } catch {
      return createLlmJudgeResult({
        score: 0,
        maxScore: 100,
        summary: raw.trim(),
        strengths: [],
        fixes: [],
        ranAt,
      })
    }
  }
}
