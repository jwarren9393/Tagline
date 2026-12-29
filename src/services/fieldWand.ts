import { getSettings, resolveFastModel } from '@/db/taglineDb'
import { SystemPrompts } from '@/prompts/systemPrompts'
import {
  detectOverlongLines,
  formatCadenceBudgetBlock,
  formatOverlongLinesForPrompt,
  resolveCadenceBudget,
} from '@/services/cadenceBudget'
import { NanoGptClient, extractJsonObject } from '@/services/nanogptClient'
import {
  formatVoiceAndRealDetailsBlock,
  stripMarkdownFences,
} from '@/services/lyricPipeline'
import { sanitizeExcludeStyles } from '@/services/sunoLimits'
import type { InspirationDna, VoiceRegister } from '@/types/tagline'

export type WandFieldMode = 'title' | 'style' | 'exclude' | 'lyrics' | 'idea'

export interface FieldWandContext {
  title?: string
  lyrics?: string
  stylePrompt?: string
  excludeStyles?: string
  idea?: string
  realDetails?: string
  voiceRegister?: VoiceRegister
  genreLabel?: string
  styleSeed?: string
  moods?: readonly string[]
  targetBpm?: number | null
  inspiration?: InspirationDna | null
  referenceVibes?: string
  constraints?: string
}

export interface FieldWandResult {
  field: WandFieldMode
  summary: string
  proposedText?: string
  titleSuggestions?: string[]
}

export interface FieldWandMeta {
  label: string
  heading: string
  description: string
  placeholder: string
  ctaLabel: string
}

export const FIELD_WAND_META: Record<WandFieldMode, FieldWandMeta> = {
  title: {
    label: 'Title',
    heading: 'Title ideas',
    description:
      'Optional vibe or direction — or leave blank to generate 3–5 punchy, non-cliché titles from your song.',
    placeholder: 'e.g., Dry, late-night, one or two words…',
    ctaLabel: 'Suggest titles',
  },
  style: {
    label: 'Style',
    heading: 'Style prompt wand',
    description:
      'Describe the sound or artist vibe in plain English (artist names are translated into name-free, Suno-safe tags).',
    placeholder: 'e.g., vocals like early Weeknd, beat like 90s southern soul…',
    ctaLabel: 'Rewrite style',
  },
  exclude: {
    label: 'Exclude',
    heading: 'Exclude Styles wand',
    description:
      'Optional direction — or leave blank to suggest clashing styles to exclude based on your Style prompt.',
    placeholder: 'e.g., Keep it raw, no glossy pop vocals or trap hats…',
    ctaLabel: 'Suggest excludes',
  },
  lyrics: {
    label: 'Lyrics',
    heading: 'Lyrics wand',
    description:
      'Give a targeted tweak (or leave blank to tighten flow and imagery while preserving structure).',
    placeholder: 'e.g., Make Verse 2 rhyme tighter and cut vague lines…',
    ctaLabel: 'Rewrite lyrics',
  },
  idea: {
    label: 'Song idea',
    heading: 'Expand song idea',
    description:
      'Optional direction — or leave blank to sharpen your rough one-liner into a richer concept.',
    placeholder: 'e.g., Make it funnier and set after a shift change…',
    ctaLabel: 'Sharpen idea',
  },
}

/**
 * Cleans and deduplicates AI-generated title suggestions to a crisp 1–5 items
 * (targeting 3–5 suggestions when returned by the LLM).
 */
export function normalizeTitleSuggestions(raw: unknown, max = 5): string[] {
  const candidates: string[] = []
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') candidates.push(item)
    }
  } else if (typeof raw === 'string') {
    for (const line of raw.split(/\r?\n|;/)) {
      candidates.push(line)
    }
  }

  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of candidates) {
    const cleaned = entry
      .trim()
      .replace(/^(?:[-*•]|\d+[.)])\s*/, '')
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
      .trim()
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(cleaned)
    if (out.length >= max) break
  }
  return out
}

function truncateClean(value: string, max = 900): string {
  const trimmed = value.trim()
  if (trimmed.length <= max) return trimmed
  return trimmed.slice(0, max).trim()
}

const WAND_TEXT_KEYS = [
  'text',
  'style',
  'stylePrompt',
  'exclude_styles',
  'excludeStyles',
  'lyrics',
  'idea',
] as const

const WAND_TITLE_KEYS = ['title_suggestions', 'titleSuggestions', 'titles'] as const

const WAND_KNOWN_KEY_RE =
  /"(?:summary|text|style|stylePrompt|exclude_styles|excludeStyles|lyrics|idea|title_suggestions|titleSuggestions|titles)"\s*:/

/**
 * Strips surrounding markdown code fences (including when surrounded by prose).
 */
function stripSurroundingCodeFences(raw: string): string {
  const stripped = stripMarkdownFences(raw)
  const fencedMatch = stripped.match(/```(?:json)?\s*\r?\n?([\s\S]*?)```/i)
  if (fencedMatch && fencedMatch[1].trim().length > 0) {
    return fencedMatch[1].trim()
  }
  return stripped
}

/**
 * Repairs unescaped literal control characters (newlines, tabs, etc.) inside
 * quoted JSON string values so `JSON.parse` can succeed on LLM output.
 */
function repairJsonControlChars(input: string): string {
  let out = ''
  let inString = false
  let escaped = false

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (inString) {
      if (escaped) {
        escaped = false
        if (ch === '\n') {
          out += '\\n'
        } else if (ch === '\r') {
          out += '\\r'
        } else if (ch === '\t') {
          out += '\\t'
        } else {
          out += ch
        }
        continue
      }
      if (ch === '\\') {
        escaped = true
        out += ch
        continue
      }
      if (ch === '"') {
        inString = false
        out += ch
        continue
      }
      if (ch === '\n') {
        out += '\\n'
        continue
      }
      if (ch === '\r') {
        out += '\\r'
        continue
      }
      if (ch === '\t') {
        out += '\\t'
        continue
      }
      const code = ch.charCodeAt(0)
      if (code < 0x20) {
        out += `\\u${code.toString(16).padStart(4, '0')}`
        continue
      }
      out += ch
      continue
    }

    if (ch === '"') {
      inString = true
    }
    out += ch
  }

  return out
}

/**
 * Single-pass JSON string unescaper so leftover `\"`, `\n`, `\r`, `\t`, `\\`
 * sequences never leak into lyrics or other wand fields.
 */
function unescapeJsonStringFragment(value: string): string {
  return value.replace(
    /\\(\\|"|\/|n|r|t|b|f|u[0-9a-fA-F]{4})/g,
    (match, token: string) => {
      switch (token) {
        case '\\':
          return '\\'
        case '"':
          return '"'
        case '/':
          return '/'
        case 'n':
          return '\n'
        case 'r':
          return '\r'
        case 't':
          return '\t'
        case 'b':
          return '\b'
        case 'f':
          return '\f'
        default:
          if (token.startsWith('u') && token.length === 5) {
            const code = Number.parseInt(token.slice(1), 16)
            return Number.isFinite(code) ? String.fromCharCode(code) : match
          }
          return match
      }
    },
  )
}

function tryParseObject(candidate: string): Record<string, unknown> | null {
  try {
    const decoded = JSON.parse(candidate) as unknown
    if (typeof decoded === 'object' && decoded !== null && !Array.isArray(decoded)) {
      return decoded as Record<string, unknown>
    }
  } catch {
    // ignore
  }
  return null
}

function extractBraceSlice(input: string): string | null {
  const start = input.indexOf('{')
  const end = input.lastIndexOf('}')
  if (start >= 0 && end > start) {
    return input.slice(start, end + 1)
  }
  return null
}

function extractQuotedKeyValue(
  input: string,
  key: string,
  preferLastBrace: boolean,
): string | null {
  const keyRe = new RegExp(`"${key}"\\s*:\\s*"`)
  const match = keyRe.exec(input)
  if (!match) return null

  const valueStart = match.index + match[0].length
  const rest = input.slice(valueStart)

  // First try a stateful scan that respects escapes and stops at a closing
  // quote followed by `,` or `}` or end-of-input.
  let escaped = false
  let candidateEnd = -1
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\') {
      escaped = true
      continue
    }
    if (ch === '"') {
      const after = rest.slice(i + 1)
      if (/^\s*(?:,|\}|$)/.test(after)) {
        candidateEnd = i
        // For text/lyrics fields that may contain unescaped inner quotes before
        // the real final `"}`, keep checking if a later closing `"}` exists.
        if (!preferLastBrace) break
      }
    }
  }

  let extracted: string
  if (candidateEnd >= 0) {
    extracted = rest.slice(0, candidateEnd)
  } else {
    // Strip any trailing `" }` wrapper if the JSON was truncated or had unescaped quotes.
    extracted = rest.replace(/"?\s*\}\s*$/, '')
  }

  return unescapeJsonStringFragment(extracted).replace(/\r\n/g, '\n')
}

function extractArrayKeyValue(input: string, key: string): string[] | null {
  const keyRe = new RegExp(`"${key}"\\s*:\\s*\\[([\\s\\S]*?)\\]`)
  const match = keyRe.exec(input)
  if (!match) return null
  const inner = match[1]
  const items: string[] = []
  const itemRe = /"((?:\\[\s\S]|[^"\\])*)"/g
  let itemMatch: RegExpExecArray | null
  while ((itemMatch = itemRe.exec(inner)) !== null) {
    items.push(unescapeJsonStringFragment(itemMatch[1]))
  }
  return items.length > 0 ? items : null
}

/**
 * Fallback stateful/regex extractor for malformed wand JSON that still fails
 * `JSON.parse` after control-character repair (e.g. unescaped inner quotes or
 * trailing `"}` wrappers).
 */
function extractJsonFieldsFallback(input: string): Record<string, unknown> | null {
  const result: Record<string, unknown> = {}
  let foundAny = false

  const summary = extractQuotedKeyValue(input, 'summary', false)
  if (summary !== null) {
    result.summary = summary
    foundAny = true
  }

  for (const key of WAND_TEXT_KEYS) {
    const val = extractQuotedKeyValue(input, key, true)
    if (val !== null) {
      result[key] = val
      foundAny = true
    }
  }

  for (const key of WAND_TITLE_KEYS) {
    const arr = extractArrayKeyValue(input, key)
    if (arr !== null) {
      result[key] = arr
      foundAny = true
    }
  }

  return foundAny ? result : null
}

function looksLikeJsonWrapper(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{')) return false
  return WAND_KNOWN_KEY_RE.test(trimmed)
}

function cleanDecodedText(value: string): string {
  // Guard against leftover double-escaped `\"` or `\n` sequences from quirky models.
  let out = value.replace(/\r\n/g, '\n')
  if (/\\(?:"|n|r|t)/.test(out)) {
    out = unescapeJsonStringFragment(out)
  }
  return out
}

function parseWandJson(raw: string): Record<string, unknown> | null {
  const cleaned = stripSurroundingCodeFences(raw)
  const slice = extractBraceSlice(cleaned)

  // 1. Standard strict parse via existing helper (handles plain JSON + brace slice)
  try {
    return extractJsonObject(cleaned)
  } catch {
    // continue to repair & fallback extraction
  }

  // 2. Repair unescaped control characters inside quoted JSON strings and retry
  const repairedFull = repairJsonControlChars(cleaned)
  const parsedFull = tryParseObject(repairedFull)
  if (parsedFull) return parsedFull

  if (slice) {
    const repairedSlice = repairJsonControlChars(slice)
    const parsedSlice = tryParseObject(repairedSlice)
    if (parsedSlice) return parsedSlice
  }

  // 3. Dedicated stateful/regex field extractor
  return extractJsonFieldsFallback(slice ?? cleaned)
}

/**
 * Parses a raw LLM response for any Field Wand mode (`title`, `style`,
 * `exclude`, `lyrics`, `idea`), guarding against code fences, unescaped
 * literal newlines/tabs, leftover backslash escapes, and raw JSON leakage.
 */
export function parseFieldWandResponse(raw: string, field: WandFieldMode): FieldWandResult {
  const cleanedRaw = stripSurroundingCodeFences(raw)
  const parsed = parseWandJson(raw)

  if (field === 'title') {
    if (parsed) {
      const suggestions = normalizeTitleSuggestions(
        parsed.title_suggestions ?? parsed.titleSuggestions ?? parsed.titles,
        5,
      )
      const summary =
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? cleanDecodedText(parsed.summary).trim()
          : 'Pick a title idea below to review and apply.'
      return {
        field: 'title',
        summary,
        titleSuggestions: suggestions,
      }
    }
    if (looksLikeJsonWrapper(cleanedRaw)) {
      throw new Error('Could not read title suggestions from model response. Try again.')
    }
    const suggestions = normalizeTitleSuggestions(cleanedRaw, 5)
    return {
      field: 'title',
      summary: 'Pick a title idea below to review and apply.',
      titleSuggestions: suggestions,
    }
  }

  if (parsed) {
    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? cleanDecodedText(parsed.summary).trim()
        : `${FIELD_WAND_META[field].label} suggestion ready to review.`

    let rawText: string | null = null
    for (const key of WAND_TEXT_KEYS) {
      if (typeof parsed[key] === 'string') {
        rawText = parsed[key] as string
        break
      }
    }

    if (rawText === null) {
      if (looksLikeJsonWrapper(cleanedRaw)) {
        throw new Error(
          `Could not extract ${FIELD_WAND_META[field].label.toLowerCase()} text from model response. Try again.`,
        )
      }
      rawText = cleanedRaw
    }

    const decodedText = cleanDecodedText(rawText)
    const proposedText =
      field === 'exclude'
        ? truncateClean(sanitizeExcludeStyles(decodedText), 900)
        : field === 'style'
          ? truncateClean(decodedText, 900)
          : decodedText.trim()

    return {
      field,
      summary,
      proposedText,
    }
  }

  if (looksLikeJsonWrapper(cleanedRaw)) {
    throw new Error(
      `Could not extract ${FIELD_WAND_META[field].label.toLowerCase()} text from model response. Try again.`,
    )
  }

  const proposedText =
    field === 'exclude'
      ? truncateClean(sanitizeExcludeStyles(cleanedRaw), 900)
      : field === 'style'
        ? truncateClean(cleanedRaw, 900)
        : cleanedRaw
  return {
    field,
    summary: `${FIELD_WAND_META[field].label} suggestion ready to review.`,
    proposedText,
  }
}

export function buildFieldWandUserPrompt(params: {
  field: WandFieldMode
  currentValue: string
  instruction: string
  context?: FieldWandContext
}): string {
  const { field, currentValue, instruction, context = {} } = params
  const lines: string[] = []

  const trimmedInstruction = instruction.trim()
  if (trimmedInstruction) {
    lines.push(`USER DIRECTION:\n${trimmedInstruction}`)
  } else {
    lines.push(
      field === 'title'
        ? 'USER DIRECTION: (blank — suggest 3 to 5 punchy, non-cliché titles based on the song context)'
        : field === 'exclude'
          ? 'USER DIRECTION: (blank — suggest focused Exclude Styles tailored to the current Style prompt)'
          : field === 'style'
            ? 'USER DIRECTION: (blank — build or polish a front-loaded Suno-ready Style prompt from the current context)'
            : field === 'idea'
              ? 'USER DIRECTION: (blank — expand and sharpen this rough song idea into a concrete 2–4 sentence concept)'
              : 'USER DIRECTION: (blank — polish flow, rhyme, and concrete imagery while preserving structure and voice)',
    )
  }

  const fieldLabel = FIELD_WAND_META[field].label.toUpperCase()
  lines.push(`CURRENT ${fieldLabel}:\n${currentValue.trim() || '(empty)'}`)

  if (field !== 'title' && context.title?.trim()) {
    lines.push(`SONG TITLE: ${context.title.trim()}`)
  }
  if (context.genreLabel?.trim()) {
    lines.push(`GENRE: ${context.genreLabel.trim()}`)
  }
  if (context.moods && context.moods.length > 0) {
    lines.push(`MOODS: ${context.moods.join(', ')}`)
  }
  if (typeof context.targetBpm === 'number' && Number.isFinite(context.targetBpm)) {
    lines.push(`TARGET BPM: ${Math.round(context.targetBpm)}`)
  }
  if (context.referenceVibes?.trim()) {
    lines.push(`REFERENCE VIBES: ${context.referenceVibes.trim()}`)
  }
  if (context.constraints?.trim()) {
    lines.push(`CONSTRAINTS: ${context.constraints.trim()}`)
  }
  if (field !== 'style' && context.stylePrompt?.trim()) {
    lines.push(`CURRENT STYLE PROMPT:\n${context.stylePrompt.trim()}`)
  }
  if (field !== 'exclude' && context.excludeStyles?.trim()) {
    lines.push(`CURRENT EXCLUDE STYLES:\n${context.excludeStyles.trim()}`)
  }
  if (field !== 'idea' && context.idea?.trim()) {
    lines.push(`SONG IDEA:\n${context.idea.trim()}`)
  }
  const voiceAndDetails = formatVoiceAndRealDetailsBlock({
    voiceRegister: context.voiceRegister,
    realDetails: context.realDetails,
  })
  if (voiceAndDetails) {
    lines.push(voiceAndDetails)
  }
  if (field !== 'lyrics' && context.lyrics?.trim()) {
    lines.push(`CURRENT LYRICS:\n${context.lyrics.trim().slice(0, 3200)}`)
  }
  if (field === 'lyrics') {
    const activeStyle = context.stylePrompt?.trim() || ''
    const cadenceBudget = resolveCadenceBudget({
      targetBpm: context.targetBpm,
      inspiration: context.inspiration,
      referenceVibes: context.referenceVibes,
      stylePrompt: activeStyle,
      genreLabel: context.genreLabel,
      styleSeed: context.styleSeed,
      moods: context.moods,
    })
    const cadenceBlock = formatCadenceBudgetBlock(cadenceBudget, activeStyle)
    if (cadenceBlock) {
      lines.push(cadenceBlock)
    }
    const overlongBlock = formatOverlongLinesForPrompt(
      detectOverlongLines(currentValue, cadenceBudget),
      cadenceBudget,
    )
    if (overlongBlock) {
      lines.push(overlongBlock)
    }
  }

  return lines.join('\n\n')
}

export class FieldWandService {
  private readonly client: NanoGptClient

  constructor(client: NanoGptClient = new NanoGptClient()) {
    this.client = client
  }

  private async resolveModel(field: WandFieldMode, explicitModel?: string): Promise<string> {
    if (explicitModel && explicitModel.trim().length > 0) return explicitModel.trim()
    const settings = await getSettings()
    if (field === 'lyrics') return settings.nanogpt_model
    return resolveFastModel(settings)
  }

  async run(params: {
    field: WandFieldMode
    currentValue: string
    instruction?: string
    context?: FieldWandContext
    model?: string
  }): Promise<FieldWandResult> {
    const model = await this.resolveModel(params.field, params.model)
    const raw = await this.client.chat({
      system: SystemPrompts.fieldWandSystem(params.field),
      user: buildFieldWandUserPrompt({
        field: params.field,
        currentValue: params.currentValue,
        instruction: params.instruction ?? '',
        context: params.context,
      }),
      temperature: params.field === 'title' ? 0.85 : params.field === 'lyrics' ? 0.75 : 0.65,
      model,
    })

    return parseFieldWandResponse(raw, params.field)
  }
}
