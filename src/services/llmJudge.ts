import { SystemPrompts } from '@/prompts/systemPrompts'
import {
  detectOverlongLines,
  formatCadenceBudgetBlock,
  formatOverlongLinesForPrompt,
  resolveCadenceBudget,
  resolveCadenceBudgetForIdea,
  type CadenceBudget,
} from '@/services/cadenceBudget'
import { normalizeTitleSuggestions } from '@/services/fieldWand'
import { sanitizeExcludeStyles } from '@/services/sunoLimits'
import type { GenerationResult, LlmJudgeSummary, SongIdea } from '@/types/tagline'
import { NanoGptClient, extractJsonObject } from '@/services/nanogptClient'

export interface LlmJudgeResult extends LlmJudgeSummary {
  readonly label: string
  toDisplayNotes(): string
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((e) => String(e).trim()).filter((s) => s.length > 0)
}

function optionalRewrite(raw: unknown, current: string): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (trimmed === current.trim()) return undefined
  return trimmed.slice(0, 900)
}

/**
 * Normalizes AI Review list items (strengths / suggestions).
 * Preserves JSON array elements intact — NEVER splits on `;` or `—` so rich,
 * self-contained actionable edits stay together as a single checkbox.
 * Only falls back to newline / bullet splitting when given a raw non-array string.
 */
export function normalizeJudgeItems(
  items: readonly string[] | string | null | undefined,
): string[] {
  if (!items) return []
  if (Array.isArray(items)) {
    return items
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
  }

  if (typeof items !== 'string') return []
  const trimmed = items.trim()
  if (!trimmed) return []

  return trimmed
    .split(/\r?\n+/)
    .map((line) => line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter((line) => line.length > 0)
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
  const titles = normalizeTitleSuggestions(result.titleSuggestions, 5)
  if (strengths.length > 0) {
    lines.push('Strengths:')
    for (const s of strengths) lines.push(`- ${s}`)
  }
  if (fixes.length > 0) {
    lines.push('Suggestions:')
    for (const f of fixes) lines.push(`- ${f}`)
  }
  if (result.styleRewrite) {
    lines.push(`Style rewrite: ${result.styleRewrite}`)
  }
  if (result.excludeRewrite) {
    lines.push(`Exclude rewrite: ${result.excludeRewrite}`)
  }
  if (titles.length > 0) {
    lines.push(`Title ideas: ${titles.join(', ')}`)
  }
  return lines.join('\n').trim()
}

export function createReviewId(): string {
  return `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}

export function createLlmJudgeResult(summary: LlmJudgeSummary): LlmJudgeResult {
  const pct = summary.maxScore === 0 ? 0 : Math.round((summary.score / summary.maxScore) * 100)
  const reviewedAt = summary.reviewedAt ?? summary.ranAt
  const normalized: LlmJudgeSummary = {
    ...summary,
    id: summary.id ?? createReviewId(),
    reviewedAt,
  }
  return {
    ...normalized,
    label: `AI Review ${pct}%`,
    toDisplayNotes: () => formatJudgeDisplayNotes(normalized),
  }
}

/**
 * Unified AI Review pass focused on rhyme feel & flow, cliché / AI-slop
 * detection, hook strength & emotional punch, actionable rewrite
 * suggestions, plus optional Style/Exclude rewrites and 3–5 Title ideas.
 * Exact syllable math and character counts are handled locally.
 */
export class LlmJudge {
  private readonly client: NanoGptClient

  constructor(client: NanoGptClient = new NanoGptClient()) {
    this.client = client
  }

  async judge(params: {
    result: GenerationResult
    idea?: SongIdea
    targetBpm?: number | null
    cadenceBudget?: CadenceBudget | null
    localEvalLabel?: string
    model?: string
  }): Promise<LlmJudgeResult> {
    const { result, model, idea, targetBpm, cadenceBudget } = params
    const resolvedCadence =
      cadenceBudget !== undefined
        ? cadenceBudget
        : idea
          ? resolveCadenceBudgetForIdea(idea, result.stylePrompt)
          : resolveCadenceBudget({
              targetBpm,
              stylePrompt: result.stylePrompt,
            })
    const cadenceBlock = formatCadenceBudgetBlock(resolvedCadence, result.stylePrompt)
    const overlongBlock = formatOverlongLinesForPrompt(
      detectOverlongLines(result.lyrics, resolvedCadence),
      resolvedCadence,
    )
    const cadenceSection = [cadenceBlock, overlongBlock].filter(Boolean).join('\n\n')
    const raw = await this.client.chat({
      system: SystemPrompts.llmJudgeSystem(),
      user: `TITLE: ${result.title.trim() || '(Untitled)'}

STYLE:
${result.stylePrompt}

EXCLUDE:
${result.excludeStyles}${cadenceSection ? `\n\n${cadenceSection}` : ''}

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
      const styleRewrite = optionalRewrite(
        map.style_rewrite ?? map.styleRewrite,
        result.stylePrompt,
      )
      const rawExcludeRewrite = optionalRewrite(
        map.exclude_rewrite ?? map.excludeRewrite,
        result.excludeStyles,
      )
      const excludeRewrite = rawExcludeRewrite
        ? optionalRewrite(sanitizeExcludeStyles(rawExcludeRewrite), result.excludeStyles)
        : undefined
      const titleSuggestions = normalizeTitleSuggestions(
        map.title_suggestions ?? map.titleSuggestions ?? map.titles,
        5,
      )
      const rawStrengths = Array.isArray(map.strengths)
        ? stringList(map.strengths)
        : typeof map.strengths === 'string'
          ? map.strengths
          : []
      const rawFixes = Array.isArray(map.fixes)
        ? stringList(map.fixes)
        : typeof map.fixes === 'string'
          ? map.fixes
          : []

      return createLlmJudgeResult({
        score: Number.isFinite(score) ? score : 0,
        maxScore: Number.isFinite(maxScore) && maxScore > 0 ? maxScore : 100,
        summary: summaryText,
        strengths: normalizeJudgeItems(rawStrengths),
        fixes: normalizeJudgeItems(rawFixes),
        ...(styleRewrite ? { styleRewrite } : {}),
        ...(excludeRewrite ? { excludeRewrite } : {}),
        ...(titleSuggestions.length > 0 ? { titleSuggestions } : {}),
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
