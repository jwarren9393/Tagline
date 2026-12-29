import { getVoiceRegisterOption, normalizeVoiceRegister } from '@/data/voiceRegisters'
import { getSettings, resolveFastModel } from '@/db/taglineDb'
import { SystemPrompts } from '@/prompts/systemPrompts'
import {
  detectOverlongLines,
  formatCadenceBudgetBlock,
  formatOverlongLinesForPrompt,
  resolveCadenceBudget,
  resolveCadenceBudgetForIdea,
  resolveCadenceBudgetForRescue,
  type CadenceBudget,
} from '@/services/cadenceBudget'
import {
  ClicheDetector,
  formatLocalCraftFlagsForPrompt,
} from '@/services/clicheDetector'
import {
  DEFAULT_DNA_BORROW,
  InspirationDnaService,
  formatAudioProfileLines,
  getDnaCadenceNotes,
  getDnaSoundGrooveTags,
  getDnaVocalTags,
  resolveDnaBorrow,
  sanitizeNameFreeTags,
  stripReferenceNames,
} from '@/services/inspirationDnaService'
import { LineLockService } from '@/services/lineLockService'
import {
  formatMusicBrainzBrief,
  isMusicBrainzHintEmpty,
} from '@/services/musicbrainzClient'
import {
  formatGeniusBrief,
  geniusHintHasLyrics,
  isGeniusHintEmpty,
} from '@/services/geniusClient'
import {
  NanoGptClient,
  PipelineCancellationToken,
  PipelineCancelledError,
  extractJsonObject,
  type TokenCallback,
} from '@/services/nanogptClient'
import { promptEval } from '@/services/promptEval'
import { sanitizeExcludeStyles, sanitizeStylePrompt } from '@/services/sunoLimits'
import { SyllableAnalyzer } from '@/services/syllableAnalyzer'
import type {
  AbVariant,
  GenerationResult,
  InspirationDna,
  LockedLine,
  LyricFeedback,
  LyricRescueInput,
  PipelinePass,
  RescueModePreset,
  SongIdea,
  VoiceRegister,
} from '@/types/tagline'

export { sanitizeExcludeStyles, sanitizeStylePrompt }

export type PassProgressCallback = (passes: PipelinePass[]) => void
export type ArtifactsCallback = (artifacts: Record<string, string>) => void

const STREAM_THROTTLE_MS = 60

export function stripMarkdownFences(text: string): string {
  let t = text.trim()
  if (t.startsWith('```')) {
    const firstNl = t.indexOf('\n')
    if (firstNl > 0) t = t.slice(firstNl + 1)
    if (t.endsWith('```')) {
      t = t.slice(0, t.length - 3)
    }
  }
  return t.trim()
}

/**
 * Strips surrounding markdown code fences (including when surrounded by prose).
 */
export function stripSurroundingCodeFences(raw: string): string {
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
export function repairJsonControlChars(input: string): string {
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
 * sequences never leak into lyrics or other extracted fields.
 */
export function unescapeJsonStringFragment(value: string): string {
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

export function cleanDecodedJsonText(value: string): string {
  let out = value.replace(/\r\n/g, '\n')
  if (/\\(?:"|n|r|t|\\)/.test(out)) {
    out = unescapeJsonStringFragment(out)
  }
  return out
}

function tryParseJsonObject(candidate: string): Record<string, unknown> | null {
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

export function extractBraceSlice(input: string): string | null {
  const start = input.indexOf('{')
  const end = input.lastIndexOf('}')
  if (start >= 0 && end > start) {
    return input.slice(start, end + 1)
  }
  return null
}

/**
 * Stateful extractor for a quoted JSON string property. Tolerates literal
 * newlines/tabs and unescaped inner quotes. When `knownKeys` is supplied,
 * stops at the first closing quote followed by `, "<knownKey>":` or `}` so
 * multi-key objects like `{ "title": ..., "lyrics": ..., "notes": ... }` never
 * swallow subsequent fields into `lyrics`.
 */
export function extractQuotedKeyValue(
  input: string,
  key: string,
  preferLastBrace: boolean,
  knownKeys?: readonly string[],
): string | null {
  const keyRe = new RegExp(`"${key}"\\s*:\\s*"`)
  const match = keyRe.exec(input)
  if (!match) return null

  const valueStart = match.index + match[0].length
  const rest = input.slice(valueStart)
  const nextKeyRe =
    knownKeys && knownKeys.length > 0
      ? new RegExp(`^\\s*(?:,\\s*"(?:${knownKeys.join('|')})"\\s*:|\\}\\s*$)`)
      : null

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
      if (nextKeyRe && nextKeyRe.test(after)) {
        candidateEnd = i
        break
      }
      if (/^\s*(?:,|\}|$)/.test(after)) {
        candidateEnd = i
        if (!preferLastBrace) break
      }
    }
  }

  let extracted: string
  if (candidateEnd >= 0) {
    extracted = rest.slice(0, candidateEnd)
  } else {
    extracted = rest.replace(/"?\s*\}\s*$/, '')
  }

  return cleanDecodedJsonText(extracted)
}

export function extractArrayKeyValue(input: string, key: string): string[] | null {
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
 * Parses an LLM JSON object with code-fence stripping and literal control-char
 * repair inside quoted strings. Returns `null` if strict + repaired parsing fail.
 */
export function parseHardenedJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = stripSurroundingCodeFences(raw)
  const slice = extractBraceSlice(cleaned)

  try {
    return extractJsonObject(cleaned)
  } catch {
    // continue to control-char repair
  }

  const repairedFull = repairJsonControlChars(cleaned)
  const parsedFull = tryParseJsonObject(repairedFull)
  if (parsedFull) return parsedFull

  if (slice) {
    const repairedSlice = repairJsonControlChars(slice)
    const parsedSlice = tryParseJsonObject(repairedSlice)
    if (parsedSlice) return parsedSlice
  }

  return null
}

const OPTIMIZE_KNOWN_KEYS = ['title', 'lyrics', 'notes'] as const
const OPTIMIZE_WRAPPER_RE = /"(?:title|lyrics|notes)"\s*:/

export interface ParsedOptimizeResponse {
  title: string
  lyrics: string
  notes: string
  /** True when the response was JSON (or a JSON wrapper) rather than raw lyrics. */
  wasJson: boolean
}

/**
 * Hardened parser for the `Suno optimize` pass (`{ title, lyrics, notes }`).
 * - Strips markdown code fences.
 * - Repairs unescaped literal newlines/tabs inside quoted strings before retrying `JSON.parse`.
 * - Falls back to per-key stateful extraction if `JSON.parse` still fails.
 * - Unescapes any leftover `\"` / `\n` sequences in extracted fields.
 * - Never leaks raw `{ "title": ... "lyrics": ... "notes": ... }` JSON into `lyrics`.
 */
export function parseOptimizeResponse(raw: string): ParsedOptimizeResponse {
  const cleaned = stripSurroundingCodeFences(raw)
  const slice = extractBraceSlice(cleaned)

  const parsed = parseHardenedJsonObject(raw)
  if (parsed) {
    const rawLyrics = typeof parsed.lyrics === 'string' ? cleanDecodedJsonText(parsed.lyrics).trim() : ''
    const rawTitle = typeof parsed.title === 'string' ? cleanDecodedJsonText(parsed.title).trim() : ''
    const rawNotes = typeof parsed.notes === 'string' ? cleanDecodedJsonText(parsed.notes).trim() : ''
    return {
      title: rawTitle,
      lyrics: rawLyrics,
      notes: rawNotes,
      wasJson: true,
    }
  }

  const target = slice ?? cleaned
  const looksLikeWrapper =
    (cleaned.trim().startsWith('{') || slice !== null) && OPTIMIZE_WRAPPER_RE.test(target)

  if (looksLikeWrapper) {
    const title = (extractQuotedKeyValue(target, 'title', false, OPTIMIZE_KNOWN_KEYS) ?? '').trim()
    const lyrics = (extractQuotedKeyValue(target, 'lyrics', true, OPTIMIZE_KNOWN_KEYS) ?? '').trim()
    const notes = (extractQuotedKeyValue(target, 'notes', false, OPTIMIZE_KNOWN_KEYS) ?? '').trim()
    return {
      title,
      lyrics,
      notes,
      wasJson: true,
    }
  }

  return {
    title: '',
    lyrics: cleaned,
    notes: '',
    wasJson: false,
  }
}

function truncateText(s: string, max: number): string {
  if (s.length <= max) return s
  return s.slice(0, max).trim()
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((v) => String(v).trim()).filter((s) => s.length > 0)
}

export interface RescueFlags {
  preserveStructureStrictly: boolean
  tightenVerseLength: boolean
  rewriteChorus: boolean
  punchUpRhymes: boolean
  cutCliches: boolean
  remasterStyle: boolean
}

export interface RescueModePresetConfig {
  readonly id: RescueModePreset
  readonly label: string
  readonly description: string
  readonly flags: RescueFlags
}

export const RESCUE_MODE_PRESETS: readonly RescueModePresetConfig[] = [
  {
    id: 'light_polish',
    label: 'Light polish',
    description: 'Keep structure and Style; sharpen rhymes and cut clichés',
    flags: {
      preserveStructureStrictly: true,
      tightenVerseLength: false,
      rewriteChorus: false,
      punchUpRhymes: true,
      cutCliches: true,
      remasterStyle: false,
    },
  },
  {
    id: 'heavy_remaster',
    label: 'Heavy remaster',
    description: 'Full overhaul across structure, verses, chorus, and Style',
    flags: {
      preserveStructureStrictly: false,
      tightenVerseLength: true,
      rewriteChorus: true,
      punchUpRhymes: true,
      cutCliches: true,
      remasterStyle: true,
    },
  },
  {
    id: 'vibe_shift',
    label: 'Vibe shift',
    description: 'Keep core story while reshaping phrasing & Style toward your intent',
    flags: {
      preserveStructureStrictly: true,
      tightenVerseLength: false,
      rewriteChorus: false,
      punchUpRhymes: true,
      cutCliches: true,
      remasterStyle: true,
    },
  },
] as const

export function resolveRescueFlags(input: LyricRescueInput): RescueFlags {
  return {
    preserveStructureStrictly: input.preserveStructureStrictly ?? true,
    tightenVerseLength: input.tightenVerseLength ?? false,
    rewriteChorus: input.rewriteChorus ?? false,
    punchUpRhymes: input.punchUpRhymes ?? true,
    cutCliches: input.cutCliches ?? true,
    remasterStyle: input.remasterStyle ?? true,
  }
}

export function matchRescuePreset(input: LyricRescueInput): RescueModePreset | null {
  const flags = resolveRescueFlags(input)
  for (const preset of RESCUE_MODE_PRESETS) {
    if (
      flags.preserveStructureStrictly === preset.flags.preserveStructureStrictly &&
      flags.tightenVerseLength === preset.flags.tightenVerseLength &&
      flags.rewriteChorus === preset.flags.rewriteChorus &&
      flags.punchUpRhymes === preset.flags.punchUpRhymes &&
      flags.cutCliches === preset.flags.cutCliches &&
      flags.remasterStyle === preset.flags.remasterStyle
    ) {
      return preset.id
    }
  }
  return null
}

export function activeRescueConstraintLabels(input: LyricRescueInput): string[] {
  const flags = resolveRescueFlags(input)
  const labels: string[] = []
  labels.push(
    flags.preserveStructureStrictly ? 'Strict structure' : 'Flexible structure',
  )
  if (flags.tightenVerseLength) labels.push('Tighten verses')
  if (flags.rewriteChorus) labels.push('Rewrite chorus')
  if (flags.punchUpRhymes) labels.push('Punch up rhymes')
  if (flags.cutCliches) labels.push('Cut clichés')
  if (!flags.remasterStyle) labels.push('Keep original Style')
  return labels
}

/**
 * Formats the ACTIVE RESCUE CONSTRAINTS block passed into diagnose, rewrite,
 * anti-slop, and optimize passes.
 */
export function constraintsPromptBlock(input: LyricRescueInput): string {
  const flags = resolveRescueFlags(input)
  const lines = ['ACTIVE RESCUE CONSTRAINTS (mandatory):']
  if (flags.preserveStructureStrictly) {
    lines.push(
      '- PRESERVE STRUCTURE STRICTLY: keep the exact section order, section tags, and approximate line counts per section.',
    )
  } else {
    lines.push(
      '- FLEXIBLE STRUCTURE: you may trim or adjust line counts and tighten sections where it improves groove and impact.',
    )
  }
  if (flags.tightenVerseLength) {
    lines.push(
      '- TIGHTEN VERSE LENGTH: compress wordy verse lines toward ~6–8 syllables where natural without losing the story.',
    )
  }
  if (flags.rewriteChorus) {
    lines.push(
      '- REWRITE CHORUS: invent a stronger, shorter, concrete hook for this song (do not recycle weak or cliché chorus lines).',
    )
  } else {
    lines.push(
      '- KEEP CHORUS IDENTITY: if the existing chorus hook works and is not cliché, keep or lightly sharpen it.',
    )
  }
  if (flags.punchUpRhymes) {
    lines.push(
      '- PUNCH UP RHYMES: upgrade weak, predictable, or unrhymed pairs to sharper, natural end rhymes (AABB or ABAB) without forced odd words.',
    )
  } else {
    lines.push(
      '- KEEP RHYME FEEL: preserve the existing rhyme patterns unless a line is clearly broken.',
    )
  }
  if (flags.cutCliches) {
    lines.push(
      '- CUT CLICHÉS / AI-SLOP: aggressively strip generic clichés, neon/shadow/forever filler, and AI prop inventories.',
    )
  } else {
    lines.push(
      '- LIGHT CLICHÉ TOUCH: keep the original phrasing where it feels intentional; only soften the stiffest filler.',
    )
  }
  if (flags.remasterStyle) {
    lines.push(
      '- REMASTER STYLE: polish Style and Exclude for remix/cover paste-back.',
    )
  } else {
    lines.push(
      '- KEEP ORIGINAL STYLE: leave the pasted Style prompt untouched.',
    )
  }
  return lines.join('\n')
}

export function hasInspirationSource(idea: SongIdea): boolean {
  const insp = idea.inspiration
  if (!insp) return false
  return (
    asString(insp.artist).length > 0 ||
    asString(insp.songTitle).length > 0 ||
    asString(insp.pastedExcerpt).length > 0 ||
    asString(insp.summary).length > 0
  )
}

export function isRescueInputValid(input: LyricRescueInput): boolean {
  return input.lyrics.trim().length >= 40
}

/**
 * Extracts quoted raw anchor phrases ("..." or “...”) from realDetails so prompts
 * explicitly protect their wording, grit, and dialect verbatim.
 */
export function extractQuotedAnchors(realDetails: string): string[] {
  if (!realDetails || !realDetails.trim()) return []
  const anchors: string[] = []
  const seen = new Set<string>()
  const re = /"([^"\n]{2,})"|“([^”\n]{2,})”/g
  let match: RegExpExecArray | null
  while ((match = re.exec(realDetails)) !== null) {
    const phrase = (match[1] ?? match[2] ?? '').trim()
    if (!phrase) continue
    const key = phrase.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    anchors.push(phrase)
  }
  return anchors
}

export function formatVoiceAndRealDetailsBlock(params: {
  voiceRegister?: VoiceRegister | null
  realDetails?: string
}): string {
  const parts: string[] = []
  const reg = normalizeVoiceRegister(params.voiceRegister)
  const opt = getVoiceRegisterOption(reg)
  if (params.voiceRegister !== undefined) {
    parts.push(`VOICE & PHRASING REGISTER: ${opt.label}\n${opt.promptGuidance}`)
  }
  const details = params.realDetails?.trim() ?? ''
  if (details.length > 0) {
    const quoted = extractQuotedAnchors(details)
    const detailLines = [
      'REAL DETAILS / ANCHORS TO WEAVE IN (use these real specifics instead of generic AI props):',
      details,
      'SACRED / QUOTED LINES RULE: Anything inside quotation marks (or explicitly marked to keep) is a PROTECTED RAW ANCHOR — weave around it and preserve its wording, grit, dialect, and phrasing verbatim instead of polishing it into textbook English.',
    ]
    if (quoted.length > 0) {
      detailLines.push(
        `PROTECTED RAW ANCHORS (preserve verbatim):\n${quoted.map((q) => `- "${q}"`).join('\n')}`,
      )
    }
    parts.push(detailLines.join('\n'))
  }
  return parts.join('\n\n')
}

export function formatIdeaPromptBlock(idea: SongIdea): string {
  const lines: string[] = [`SONG IDEA:\n${idea.rawIdea.trim()}`]
  const voiceAndDetails = formatVoiceAndRealDetailsBlock({
    voiceRegister: idea.voiceRegister ?? 'auto',
    realDetails: idea.realDetails,
  })
  if (voiceAndDetails) {
    lines.push(`\n${voiceAndDetails}`)
  }
  if (idea.titleHint?.trim()) lines.push(`\nTITLE HINT: ${idea.titleHint.trim()}`)
  if (idea.genre) {
    lines.push(
      `\nGENRE: ${idea.genre.label}`,
      `STRUCTURE HINT: ${idea.genre.structureHint}`,
      `VERSE SYLLABLES: ${idea.genre.verseSyllables}`,
      `CHORUS SYLLABLES: ${idea.genre.chorusSyllables}`,
    )
    if (idea.genre.notes?.trim()) lines.push(`GENRE NOTES: ${idea.genre.notes.trim()}`)
  }
  if (idea.moods && idea.moods.length > 0) {
    lines.push(`\nMOODS: ${idea.moods.join(', ')}`)
  }
  if (typeof idea.targetBpm === 'number' && Number.isFinite(idea.targetBpm)) {
    lines.push(`\nTARGET BPM: ${Math.round(idea.targetBpm)}`)
  }
  if (idea.referenceVibes?.trim()) {
    lines.push(`\nREFERENCE VIBES: ${idea.referenceVibes.trim()}`)
  }
  if (idea.constraints?.trim()) {
    lines.push(`\nCONSTRAINTS: ${idea.constraints.trim()}`)
  }
  const cadenceBudget = resolveCadenceBudgetForIdea(idea)
  const cadenceBlock = formatCadenceBudgetBlock(cadenceBudget)
  if (cadenceBlock) {
    lines.push(`\n${cadenceBlock}`)
  }
  const dna = idea.inspiration
  if (dna) {
    const borrow = resolveDnaBorrow(dna)
    const forbidden = [dna.artist, dna.songTitle].filter(Boolean)
    const dnaParts: string[] = []

    if (borrow.vocals) {
      const vocalTags = getDnaVocalTags(dna)
      if (vocalTags.length > 0) {
        dnaParts.push(`Vocals (name-free): ${vocalTags.join(', ')}`)
      } else if (dna.vocalCharacter?.trim()) {
        const cleanVocal = stripReferenceNames(dna.vocalCharacter, forbidden)
        if (cleanVocal) dnaParts.push(`Vocal: ${cleanVocal}`)
      }
    }

    if (borrow.soundGroove) {
      const soundTags = getDnaSoundGrooveTags(dna)
      if (soundTags.length > 0) {
        dnaParts.push(`Sound & groove (name-free): ${soundTags.join(', ')}`)
      }
      if (dna.productionHints?.trim()) {
        const cleanProd = stripReferenceNames(dna.productionHints, forbidden)
        if (cleanProd) dnaParts.push(`Production: ${cleanProd}`)
      }
      if (dna.styleSeedHints?.trim()) {
        const cleanSeed = stripReferenceNames(dna.styleSeedHints, forbidden)
        if (cleanSeed) dnaParts.push(`Style seed hints: ${cleanSeed}`)
      }
      if (dna.musicBrainzTags?.length && soundTags.length === 0) {
        const cleanMb = sanitizeNameFreeTags(dna.musicBrainzTags, forbidden)
        if (cleanMb.length > 0) dnaParts.push(`Genre tags: ${cleanMb.join(', ')}`)
      }
    }

    if (borrow.lyricCadence) {
      const cadenceNotes = getDnaCadenceNotes(dna)
      if (cadenceNotes.length > 0) {
        dnaParts.push(`Lyric cadence (no copying): ${cadenceNotes.join('; ')}`)
      } else if (dna.lyricCraft?.length) {
        const cleanCraft = sanitizeNameFreeTags(dna.lyricCraft, forbidden)
        if (cleanCraft.length > 0) dnaParts.push(`Lyric craft: ${cleanCraft.join(', ')}`)
      }
    }

    if (borrow.tempoBpm) {
      const audioLines = formatAudioProfileLines(dna.audioProfile)
      if (audioLines) {
        const safeAudio = audioLines
          .split('\n')
          .filter((l) => !/^Track:|^Album:/i.test(l.trim()))
          .map((l) =>
            /^Duration:/i.test(l.trim())
              ? `${l} (structural pacing context only — NEVER emit duration tokens in Style Prompt)`
              : l,
          )
          .join('\n')
        if (safeAudio.trim()) {
          dnaParts.push(`Measured audio (${dna.audioProfile?.source ?? 'catalog'}):\n${safeAudio}`)
        }
      }
    }

    if (dna.avoidCopying?.length) {
      dnaParts.push(`AVOID COPYING: ${dna.avoidCopying.join('; ')}`)
    }

    if (dnaParts.length > 0) {
      lines.push(
        `\nINSPIRATION DNA (strictly name-free musical blueprint — NEVER leak artist names, song titles, or lyrics):\n${dnaParts.join('\n')}`,
      )
    }
  }
  return lines.join('\n')
}

export function formatRescuePromptBlock(input: LyricRescueInput): string {
  const lines: string[] = []
  if (input.title?.trim()) lines.push(`ORIGINAL TITLE: ${input.title.trim()}`)
  if (input.originalIdea?.trim()) {
    lines.push(
      `ORIGINAL SONG IDEA / INTENT (preserve this meaning, story, POV, and emotional core):\n${input.originalIdea.trim()}`,
    )
  }
  if (input.creatorNotes?.trim()) {
    lines.push(
      `RESCUE NOTES / WHAT TO FIX (specific edits/fixes to prioritize):\n${input.creatorNotes.trim()}`,
    )
  }
  if (typeof input.targetBpm === 'number' && Number.isFinite(input.targetBpm)) {
    lines.push(`TARGET BPM: ${Math.round(input.targetBpm)}`)
  }
  lines.push(constraintsPromptBlock(input))
  if (input.stylePrompt?.trim()) lines.push(`ORIGINAL STYLE:\n${input.stylePrompt.trim()}`)
  if (input.excludeStyles?.trim()) lines.push(`ORIGINAL EXCLUDE:\n${input.excludeStyles.trim()}`)
  const rescueCadence = resolveCadenceBudgetForRescue(input)
  const rescueCadenceBlock = formatCadenceBudgetBlock(rescueCadence)
  if (rescueCadenceBlock) lines.push(rescueCadenceBlock)
  lines.push(`ORIGINAL LYRICS TO RESCUE:\n${input.lyrics.trim()}`)
  return lines.join('\n\n')
}

/**
 * Returns the ID of the first failed or cancelled pass so callers can resume cleanly.
 */
export function findRetryPassId(passes: readonly PipelinePass[]): string | null {
  const failed = passes.find((p) => p.status === 'failed' || p.status === 'cancelled')
  return failed ? failed.id : null
}

export interface GenerateOptions {
  idea: SongIdea
  onProgress?: PassProgressCallback
  onArtifacts?: ArtifactsCallback
  primaryModel?: string
  fastModel?: string
  resumeFromPassId?: string | null
  existingArtifacts?: Record<string, string>
  cancelToken?: PipelineCancellationToken
  lockedLines?: readonly LockedLine[]
}

export interface RescueOptions {
  input: LyricRescueInput
  onProgress?: PassProgressCallback
  onArtifacts?: ArtifactsCallback
  primaryModel?: string
  fastModel?: string
  resumeFromPassId?: string | null
  existingArtifacts?: Record<string, string>
  cancelToken?: PipelineCancellationToken
  lockedLines?: readonly LockedLine[]
}

export interface AbExperimentResult {
  winner: 'A' | 'B'
  result: GenerationResult
  variants: AbVariant[]
}

function createThrottledTokenUpdater(
  apply: (accumulated: string) => void,
  intervalMs = STREAM_THROTTLE_MS,
): (accumulated: string) => void {
  let lastEmit = 0
  let latest = ''
  let timer: ReturnType<typeof setTimeout> | null = null

  return (accumulated: string) => {
    latest = accumulated
    const now = Date.now()
    if (now - lastEmit >= intervalMs) {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      lastEmit = now
      apply(latest)
      return
    }
    if (timer === null) {
      timer = setTimeout(() => {
        timer = null
        lastEmit = Date.now()
        apply(latest)
      }, intervalMs - (now - lastEmit))
    }
  }
}

/**
 * Multi-pass lyric + style generation & Lyric Rescue pipeline for Suno.
 * Multi-pass songwriting and lyric rescue pipeline.
 */
export class LyricPipeline {
  private readonly client: NanoGptClient
  private readonly dnaService: InspirationDnaService

  constructor(
    client: NanoGptClient = new NanoGptClient(),
    options: { dnaService?: InspirationDnaService } = {},
  ) {
    this.client = client
    this.dnaService = options.dnaService ?? new InspirationDnaService(client)
  }

  static initialPasses(withInspiration = false): PipelinePass[] {
    return [
      ...(withInspiration
        ? [
            {
              id: 'inspiration',
              label: 'Inspiration DNA',
              description: 'Abstract sonic + craft formula (never a copy)',
              status: 'pending' as const,
              output: '',
            },
          ]
        : []),
      {
        id: 'scenes',
        label: 'Voice & brief',
        description: 'Extract voice, conflict, and a few optional details',
        status: 'pending',
        output: '',
      },
      {
        id: 'arc',
        label: 'Story arc',
        description: 'Outline emotional/story arc and section jobs',
        status: 'pending',
        output: '',
      },
      {
        id: 'draft',
        label: 'Draft lyrics',
        description: 'Write singable lyrics with rhyme + structure tags',
        status: 'pending',
        output: '',
      },
      {
        id: 'cliche',
        label: 'Anti-slop pass',
        description: 'Kill pastiche; keep voice, rhyme, and substance',
        status: 'pending',
        output: '',
      },
      {
        id: 'optimize',
        label: 'Suno optimize',
        description: 'Final meter, rhyme, and delivery polish',
        status: 'pending',
        output: '',
      },
      {
        id: 'style',
        label: 'Style prompt',
        description: 'Build front-loaded Style + Exclude Styles',
        status: 'pending',
        output: '',
      },
    ]
  }

  static initialRescuePasses(): PipelinePass[] {
    return [
      {
        id: 'diagnose',
        label: 'Diagnose',
        description: 'Find slop and what is worth keeping',
        status: 'pending',
        output: '',
      },
      {
        id: 'rewrite',
        label: 'Rescue rewrite',
        description: 'Keep soul + structure; apply Tagline craft',
        status: 'pending',
        output: '',
      },
      {
        id: 'cliche',
        label: 'Anti-slop pass',
        description: 'Kill leftover pastiche; keep voice and rhyme',
        status: 'pending',
        output: '',
      },
      {
        id: 'optimize',
        label: 'Suno optimize',
        description: 'Final meter, rhyme, and delivery polish',
        status: 'pending',
        output: '',
      },
      {
        id: 'style',
        label: 'Style remaster',
        description: 'Polish Style/Exclude for remix or cover paste-back',
        status: 'pending',
        output: '',
      },
    ]
  }

  private async resolveModels(
    primaryModel?: string,
    fastModel?: string,
  ): Promise<{ primary: string; fast: string }> {
    const hasExplicitPrimary = Boolean(primaryModel && primaryModel.trim().length > 0)
    const settings = await getSettings()
    const primary = hasExplicitPrimary ? primaryModel!.trim() : settings.nanogpt_model
    const fast =
      fastModel && fastModel.trim().length > 0
        ? fastModel.trim()
        : hasExplicitPrimary
          ? primary
          : resolveFastModel(settings)
    return { primary, fast }
  }

  async generate(options: GenerateOptions): Promise<GenerationResult> {
    const {
      idea,
      onProgress,
      onArtifacts,
      resumeFromPassId,
      existingArtifacts,
      cancelToken,
      lockedLines = [],
    } = options

    const { primary: resolvedPrimary, fast: resolvedFast } = await this.resolveModels(
      options.primaryModel,
      options.fastModel,
    )

    const withInspiration = hasInspirationSource(idea)
    let passes = LyricPipeline.initialPasses(withInspiration)
    const resumeIdx = resumeFromPassId
      ? passes.findIndex((p) => p.id === resumeFromPassId)
      : 0
    const startIdx = resumeIdx < 0 ? 0 : resumeIdx

    const emitProgress = (): void => {
      onProgress?.([...passes])
    }

    const updatePass = (index: number, patch: Partial<PipelinePass>): void => {
      passes = passes.map((p, i) => (i === index ? { ...p, ...patch } : p))
      emitProgress()
    }

    const runPass = async (params: {
      index: number
      system: string
      user: string
      temperature: number
      model: string
      stripFences?: boolean
    }): Promise<string> => {
      cancelToken?.throwIfCancelled()
      updatePass(params.index, {
        status: 'running',
        output: '',
        error: undefined,
        modelUsed: params.model,
      })
      const throttled = createThrottledTokenUpdater((accumulated) => {
        if (passes[params.index].status === 'running') {
          updatePass(params.index, {
            status: 'running',
            output: accumulated,
            modelUsed: params.model,
          })
        }
      })
      try {
        const raw = await this.client.chat({
          system: params.system,
          user: params.user,
          temperature: params.temperature,
          model: params.model,
          cancelToken,
          onToken: throttled,
        })
        const text = params.stripFences ? stripMarkdownFences(raw) : raw
        updatePass(params.index, {
          status: 'done',
          output: text,
          error: undefined,
          modelUsed: params.model,
        })
        return text
      } catch (err) {
        if (err instanceof PipelineCancelledError) {
          updatePass(params.index, {
            status: 'cancelled',
            error: 'Stopped',
            modelUsed: params.model,
          })
          throw err
        }
        updatePass(params.index, {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
          modelUsed: params.model,
        })
        throw err
      }
    }

    const artifacts: Record<string, string> = { ...(existingArtifacts ?? {}) }
    const emitArtifacts = (): void => {
      onArtifacts?.({ ...artifacts })
    }

    let workingIdea: SongIdea = idea
    let index = 0

    // Optional Pass 0: Inspiration DNA
    if (withInspiration) {
      if (index < startIdx) {
        const inspRaw = artifacts.inspiration ?? ''
        if (inspRaw.trim().length > 0) {
          try {
            const parsed = JSON.parse(inspRaw) as InspirationDna
            workingIdea = { ...idea, inspiration: parsed }
          } catch {
            // keep original idea.inspiration
          }
        }
        updatePass(index, {
          status: 'done',
          output: workingIdea.inspiration?.summary || inspRaw,
          modelUsed: resolvedFast,
        })
      } else {
        const existingDna = idea.inspiration
        if (existingDna?.summary?.trim()) {
          updatePass(index, {
            status: 'done',
            output: existingDna.summary.trim(),
            modelUsed: resolvedFast,
          })
          artifacts.inspiration = JSON.stringify(existingDna, null, 2)
          emitArtifacts()
        } else {
          const enrichment = await this.dnaService.enrich({
            artist: existingDna?.artist ?? '',
            song: existingDna?.songTitle ?? '',
            pastedExcerpt: existingDna?.pastedExcerpt,
          })
          const pasted = existingDna?.pastedExcerpt?.trim() ?? ''
          // Genius lyrics are strictly ephemeral for analysis only — never persisted.
          const analysisLyrics =
            pasted || (geniusHintHasLyrics(enrichment.geniusHint) ? enrichment.geniusHint.lyrics.trim() : '')
          const userLines = [
            existingDna?.artist?.trim() ? `REFERENCE ARTIST: ${existingDna.artist.trim()}` : '',
            existingDna?.songTitle?.trim() ? `REFERENCE SONG: ${existingDna.songTitle.trim()}` : '',
            !isMusicBrainzHintEmpty(enrichment.mbHint)
              ? `MusicBrainz public metadata: ${formatMusicBrainzBrief(enrichment.mbHint)}`
              : '',
            !isGeniusHintEmpty(enrichment.geniusHint)
              ? `Genius song match (metadata only): ${formatGeniusBrief(enrichment.geniusHint)}`
              : '',
            enrichment.audioProfile
              ? `MEASURED AUDIO PROFILE (Deezer catalog — prefer these numbers over guesses):\n${formatAudioProfileLines(enrichment.audioProfile)}`
              : '',
            analysisLyrics
              ? `${pasted ? 'USER-PASTED LYRIC EXCERPT' : 'GENIUS-FETCHED LYRICS (ephemeral private analysis only — NEVER quote or reproduce)'}:\n${analysisLyrics.slice(0, 4000)}`
              : '',
          ].filter(Boolean)
          const rawDna = await runPass({
            index,
            system: SystemPrompts.inspirationDnaSystem(),
            user: userLines.join('\n\n'),
            temperature: 0.4,
            model: resolvedFast,
          })
          let dna: InspirationDna = {
            artist: existingDna?.artist ?? '',
            songTitle: existingDna?.songTitle ?? '',
            pastedExcerpt: pasted || undefined,
            summary: rawDna.trim(),
            musicBrainzTags: enrichment.mbHint.tags.length > 0 ? [...enrichment.mbHint.tags] : undefined,
            sources: enrichment.sources.length > 0 ? enrichment.sources : undefined,
            geniusUrl: enrichment.geniusHint.url || undefined,
            geniusTitle:
              enrichment.geniusHint.fullTitle || enrichment.geniusHint.title || undefined,
            audioProfile: enrichment.audioProfile ?? existingDna?.audioProfile ?? undefined,
          }
          try {
            const map = extractJsonObject(rawDna)
            const forbidden = [existingDna?.artist ?? '', existingDna?.songTitle ?? ''].filter(Boolean)
            const vocalTags = sanitizeNameFreeTags(
              asStringList(map.vocal_tags ?? map.vocalTags),
              forbidden,
            )
            const soundGrooveTags = sanitizeNameFreeTags(
              asStringList(map.sound_groove_tags ?? map.soundGrooveTags),
              forbidden,
            )
            const cadenceNotes = analysisLyrics
              ? sanitizeNameFreeTags(asStringList(map.cadence_notes ?? map.cadenceNotes), forbidden)
              : []
            dna = {
              ...dna,
              summary: asString(map.summary) || dna.summary,
              vocalTags,
              soundGrooveTags,
              cadenceNotes,
              borrow: existingDna?.borrow ?? { ...DEFAULT_DNA_BORROW },
              sonicPalette: sanitizeNameFreeTags(asStringList(map.sonic_palette), forbidden),
              lyricCraft: sanitizeNameFreeTags(asStringList(map.lyric_craft), forbidden),
              thematicTerritory: asStringList(map.thematic_territory),
              vocalCharacter: stripReferenceNames(asString(map.vocal_character), forbidden),
              productionHints: stripReferenceNames(asString(map.production_hints), forbidden),
              styleSeedHints: stripReferenceNames(asString(map.style_seed_hints), forbidden),
              avoidCopying: asStringList(map.avoid_copying),
            }
          } catch {
            // keep summary fallback
          }
          workingIdea = { ...idea, inspiration: dna }
          artifacts.inspiration = JSON.stringify(dna, null, 2)
          emitArtifacts()
        }
      }
      index++
    }

    const ideaBlock = formatIdeaPromptBlock(workingIdea)
    const cadenceBudget = resolveCadenceBudgetForIdea(workingIdea)
    const cadenceBlock = formatCadenceBudgetBlock(cadenceBudget)
    const cadenceSuffix = cadenceBlock ? `\n\n${cadenceBlock}` : ''
    let genreSeed = workingIdea.genre?.styleSeed ?? ''
    const excludeSeed = workingIdea.genre?.excludeSeed ?? ''
    const dna = workingIdea.inspiration
    if (dna) {
      const borrow = resolveDnaBorrow(dna)
      const forbidden = [dna.artist, dna.songTitle].filter(Boolean)
      if (borrow.tempoBpm && typeof dna.audioProfile?.bpm === 'number' && Number.isFinite(dna.audioProfile.bpm)) {
        const bpmBit = `${Math.round(dna.audioProfile.bpm)} BPM`
        genreSeed = genreSeed.length === 0 ? bpmBit : `${bpmBit}, ${genreSeed}`
      }
      if (borrow.vocals) {
        const vocalSeed = getDnaVocalTags(dna).join(', ')
        if (vocalSeed) {
          genreSeed = genreSeed.length === 0 ? vocalSeed : `${genreSeed}, ${vocalSeed}`
        }
      }
      if (borrow.soundGroove) {
        const cleanHints = sanitizeStylePrompt(stripReferenceNames(dna.styleSeedHints ?? '', forbidden))
        const soundSeed = cleanHints || getDnaSoundGrooveTags(dna).join(', ')
        if (soundSeed) {
          genreSeed = genreSeed.length === 0 ? soundSeed : `${genreSeed}, ${soundSeed}`
        }
      }
    }

    // Pass: scenes
    let scenesJson = ''
    if (index < startIdx) {
      scenesJson = artifacts.scenes ?? ''
      updatePass(index, { status: 'done', output: scenesJson, modelUsed: resolvedFast })
    } else {
      scenesJson = await runPass({
        index,
        system: SystemPrompts.sceneExtractionSystem(),
        user: ideaBlock,
        temperature: 0.8,
        model: resolvedFast,
      })
      artifacts.scenes = scenesJson
      emitArtifacts()
    }
    index++

    // Pass: arc
    let arcJson = ''
    if (index < startIdx) {
      arcJson = artifacts.arc ?? ''
      updatePass(index, { status: 'done', output: arcJson, modelUsed: resolvedFast })
    } else {
      arcJson = await runPass({
        index,
        system: SystemPrompts.arcOutlineSystem(),
        user: `${ideaBlock}\n\nSCENE BANK:\n${scenesJson}`,
        temperature: 0.7,
        model: resolvedFast,
      })
      artifacts.arc = arcJson
      emitArtifacts()
    }
    index++

    // Pass: draft
    let lyrics = ''
    if (index < startIdx) {
      lyrics = artifacts.draft ?? ''
      updatePass(index, { status: 'done', output: lyrics, modelUsed: resolvedPrimary })
    } else {
      lyrics = await runPass({
        index,
        system: SystemPrompts.draftLyricsSystem(),
        user: `${ideaBlock}\n\nSCENE BANK:\n${scenesJson}\n\nARC:\n${arcJson}`,
        temperature: 0.85,
        model: resolvedPrimary,
        stripFences: true,
      })
      artifacts.draft = lyrics
      emitArtifacts()
    }
    index++

    // Pass: cliche (anti-slop)
    const voiceDetailsContext = formatVoiceAndRealDetailsBlock({
      voiceRegister: workingIdea.voiceRegister ?? 'auto',
      realDetails: workingIdea.realDetails,
    })
    const voiceDetailsSuffix = voiceDetailsContext ? `\n\n${voiceDetailsContext}` : ''

    if (index < startIdx) {
      lyrics = artifacts.cliche ?? lyrics
      updatePass(index, { status: 'done', output: lyrics, modelUsed: resolvedPrimary })
    } else {
      const locksBlock = LineLockService.formatLocksPromptBlock(lockedLines)
      const lockSuffix = locksBlock.length === 0 ? '' : `\n\n${locksBlock}`
      const detectorFlags = formatLocalCraftFlagsForPrompt(lyrics, workingIdea.realDetails)
      const detectorSuffix = detectorFlags ? `\n\n${detectorFlags}` : ''
      const overlongHits = detectOverlongLines(lyrics, cadenceBudget)
      const overlongBlock = formatOverlongLinesForPrompt(overlongHits, cadenceBudget)
      const overlongSuffix = overlongBlock ? `\n\n${overlongBlock}` : ''
      lyrics = await runPass({
        index,
        system: SystemPrompts.clicheRewriteSystem(),
        user: `Rewrite for voice, rhyme, and anti-slop:\n\n${lyrics}${detectorSuffix}${overlongSuffix}${cadenceSuffix}${voiceDetailsSuffix}\n\nSCENE BANK:\n${scenesJson}${lockSuffix}`,
        temperature: 0.75,
        model: resolvedPrimary,
        stripFences: true,
      })
      lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)
      artifacts.cliche = lyrics
      emitArtifacts()
    }
    index++

    // Pass: optimize (JSON)
    const optimizeIndex = index
    let title = ''
    let notes = ''
    if (optimizeIndex < startIdx) {
      const optimized = artifacts.optimize_raw ?? ''
      const parsedOpt = parseOptimizeResponse(optimized)
      if (parsedOpt.lyrics.length > 0) lyrics = parsedOpt.lyrics
      if (parsedOpt.title.length > 0) title = parsedOpt.title
      if (parsedOpt.notes.length > 0) notes = parsedOpt.notes
      lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)
      updatePass(optimizeIndex, { status: 'done', output: lyrics, modelUsed: resolvedPrimary })
    } else {
      const locksBlock = LineLockService.formatLocksPromptBlock(lockedLines)
      const lockSuffix = locksBlock.length === 0 ? '' : `\n\n${locksBlock}`
      const detectorFlags = formatLocalCraftFlagsForPrompt(lyrics, workingIdea.realDetails)
      const detectorSuffix = detectorFlags ? `\n\n${detectorFlags}` : ''
      const overlongHits = detectOverlongLines(lyrics, cadenceBudget)
      const overlongBlock = formatOverlongLinesForPrompt(overlongHits, cadenceBudget)
      const overlongSuffix = overlongBlock ? `\n\n${overlongBlock}` : ''
      const optimized = await runPass({
        index: optimizeIndex,
        system: SystemPrompts.sunoOptimizeSystem(),
        user: `Optimize for Suno delivery:${detectorSuffix}${overlongSuffix}${cadenceSuffix}${voiceDetailsSuffix}${lockSuffix}\n\n${lyrics}`,
        temperature: 0.5,
        model: resolvedPrimary,
      })
      artifacts.optimize_raw = optimized
      emitArtifacts()
      const parsedOpt = parseOptimizeResponse(optimized)
      if (parsedOpt.lyrics.length > 0) lyrics = parsedOpt.lyrics
      if (parsedOpt.title.length > 0) title = parsedOpt.title
      if (parsedOpt.notes.length > 0) notes = parsedOpt.notes
      lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)
      updatePass(optimizeIndex, {
        status: 'done',
        output: lyrics,
        modelUsed: resolvedPrimary,
      })
    }
    index++

    // Pass: style (non-fatal if genreSeed exists)
    const styleIndex = index
    let style = sanitizeStylePrompt(genreSeed)
    let exclude = excludeSeed
    try {
      const styleRaw = await runPass({
        index: styleIndex,
        system: SystemPrompts.stylePromptSystem(),
        user: `Build Style + Exclude Styles for this song.

${ideaBlock}
${typeof idea.targetBpm === 'number' && Number.isFinite(idea.targetBpm) ? `\nTARGET TEMPO CONSTRAINT: ${Math.round(idea.targetBpm)} BPM — include ${Math.round(idea.targetBpm)} BPM in the Style prompt.\n` : ''}
GENRE STYLE SEED (refine, do not ignore genre-first ordering):
${genreSeed}

EXCLUDE SEED:
${excludeSeed}

FINAL LYRICS (for mood/energy cues only — do NOT put story or section tags in style):
${lyrics}`,
        temperature: 0.6,
        model: resolvedFast,
      })
      artifacts.style_raw = styleRaw
      emitArtifacts()
      const parsedStyle = parseHardenedJsonObject(styleRaw)
      if (parsedStyle) {
        const nextStyle = asString(parsedStyle.style)
        const nextExclude = sanitizeExcludeStyles(asString(parsedStyle.exclude_styles))
        if (nextStyle.length > 0) style = nextStyle
        if (nextExclude.length > 0) exclude = nextExclude
      } else if (styleRaw.trim().length > 0) {
        style = stripSurroundingCodeFences(styleRaw)
      }
      style = truncateText(sanitizeStylePrompt(style), 900)
      exclude = truncateText(sanitizeExcludeStyles(exclude), 900)
      updatePass(styleIndex, {
        status: 'done',
        output: `Style:\n${style}\n\nExclude:\n${exclude}`,
        modelUsed: resolvedFast,
      })
    } catch (err) {
      if (err instanceof PipelineCancelledError) throw err
      if (style.trim().length === 0) throw err
      // Non-fatal fallback: keep genreSeed & excludeSeed.
    }

    return {
      title: title || idea.titleHint?.trim() || '',
      lyrics: lyrics.trim(),
      stylePrompt: style.trim(),
      excludeStyles: exclude.trim(),
      notes,
      draftingModel: resolvedPrimary,
      passArtifacts: artifacts,
      lockedLines: [...lockedLines],
    }
  }

  /**
   * Remaster existing Suno (or other) lyrics with Tagline craft rules.
   */
  async rescue(options: RescueOptions): Promise<GenerationResult> {
    const {
      input,
      onProgress,
      onArtifacts,
      resumeFromPassId,
      existingArtifacts,
      cancelToken,
      lockedLines = [],
    } = options

    if (!isRescueInputValid(input)) {
      throw new Error('Paste at least a short block of lyrics to rescue (40+ chars).')
    }

    const { primary: resolvedPrimary, fast: resolvedFast } = await this.resolveModels(
      options.primaryModel,
      options.fastModel,
    )

    let passes = LyricPipeline.initialRescuePasses()
    const resumeIdx = resumeFromPassId
      ? passes.findIndex((p) => p.id === resumeFromPassId)
      : 0
    const startIdx = resumeIdx < 0 ? 0 : resumeIdx

    const emitProgress = (): void => {
      onProgress?.([...passes])
    }

    const updatePass = (index: number, patch: Partial<PipelinePass>): void => {
      passes = passes.map((p, i) => (i === index ? { ...p, ...patch } : p))
      emitProgress()
    }

    const runPass = async (params: {
      index: number
      system: string
      user: string
      temperature: number
      model: string
      stripFences?: boolean
    }): Promise<string> => {
      cancelToken?.throwIfCancelled()
      updatePass(params.index, {
        status: 'running',
        output: '',
        error: undefined,
        modelUsed: params.model,
      })
      const throttled = createThrottledTokenUpdater((accumulated) => {
        if (passes[params.index].status === 'running') {
          updatePass(params.index, {
            status: 'running',
            output: accumulated,
            modelUsed: params.model,
          })
        }
      })
      try {
        const raw = await this.client.chat({
          system: params.system,
          user: params.user,
          temperature: params.temperature,
          model: params.model,
          cancelToken,
          onToken: throttled,
        })
        const text = params.stripFences ? stripMarkdownFences(raw) : raw
        updatePass(params.index, {
          status: 'done',
          output: text,
          error: undefined,
          modelUsed: params.model,
        })
        return text
      } catch (err) {
        if (err instanceof PipelineCancelledError) {
          updatePass(params.index, {
            status: 'cancelled',
            error: 'Stopped',
            modelUsed: params.model,
          })
          throw err
        }
        updatePass(params.index, {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
          modelUsed: params.model,
        })
        throw err
      }
    }

    const artifacts: Record<string, string> = { ...(existingArtifacts ?? {}) }
    const emitArtifacts = (): void => {
      onArtifacts?.({ ...artifacts })
    }

    const block = formatRescuePromptBlock(input)
    const constraints = constraintsPromptBlock(input)
    const constraintLabels = activeRescueConstraintLabels(input)
    const rescueCadence = resolveCadenceBudgetForRescue(input)
    const rescueCadenceBlock = formatCadenceBudgetBlock(rescueCadence)
    const rescueCadenceSection = rescueCadenceBlock ? `\n${rescueCadenceBlock}\n` : ''
    artifacts.rescue_constraints = constraints
    artifacts.rescue_constraint_labels = constraintLabels.join(' · ')
    let index = 0

    // Pass 0: diagnose
    let diagnoseRaw = ''
    if (index < startIdx) {
      diagnoseRaw = artifacts.diagnose ?? ''
      updatePass(index, { status: 'done', output: diagnoseRaw, modelUsed: resolvedFast })
    } else {
      diagnoseRaw = await runPass({
        index,
        system: SystemPrompts.rescueDiagnoseSystem(),
        user: block,
        temperature: 0.4,
        model: resolvedFast,
      })
      artifacts.diagnose = diagnoseRaw
      emitArtifacts()
    }
    let keepHints = ''
    let fixHints = ''
    try {
      const map = extractJsonObject(diagnoseRaw)
      keepHints = asStringList(map.keep).join('; ')
      fixHints = asStringList(map.fix).join('; ')
      const summary = asString(map.summary)
      if (summary.length > 0) artifacts.diagnose_summary = summary
    } catch {
      // keep raw diagnose output
    }
    index++

    // Pass 1: rewrite
    let lyrics = ''
    if (index < startIdx) {
      lyrics = artifacts.rewrite ?? ''
      updatePass(index, { status: 'done', output: lyrics, modelUsed: resolvedPrimary })
    } else {
      const locksBlock = LineLockService.formatLocksPromptBlock(lockedLines)
      const lockSection = locksBlock.length === 0 ? '' : `\n${locksBlock}\n`
      lyrics = await runPass({
        index,
        system: SystemPrompts.rescueRewriteSystem(),
        user: `${block}

DIAGNOSIS (honor KEEP; fix FIX):
${diagnoseRaw}

KEEP HINTS: ${keepHints || '(none parsed)'}
FIX HINTS: ${fixHints || '(none parsed)'}
${lockSection}
Rewrite the full lyrics now.`,
        temperature: 0.75,
        model: resolvedPrimary,
        stripFences: true,
      })
      lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)
      artifacts.rewrite = lyrics
      emitArtifacts()
    }
    index++

    // Pass 2: cliche
    if (index < startIdx) {
      lyrics = artifacts.cliche ?? lyrics
      updatePass(index, { status: 'done', output: lyrics, modelUsed: resolvedPrimary })
    } else {
      const locksBlock = LineLockService.formatLocksPromptBlock(lockedLines)
      const lockSection = locksBlock.length === 0 ? '' : `\n${locksBlock}\n`
      const detectorFlags = formatLocalCraftFlagsForPrompt(lyrics)
      const detectorSection = detectorFlags ? `\n${detectorFlags}\n` : ''
      const overlongHits = detectOverlongLines(lyrics, rescueCadence)
      const overlongBlock = formatOverlongLinesForPrompt(overlongHits, rescueCadence)
      const overlongSection = overlongBlock ? `\n${overlongBlock}\n` : ''
      lyrics = await runPass({
        index,
        system: SystemPrompts.clicheRewriteSystem(),
        user: `Anti-slop polish for a RESCUED song (preserve original song idea + prioritize rescue notes):

${constraints}
${rescueCadenceSection}${lockSection}${detectorSection}${overlongSection}
ORIGINAL SONG IDEA / INTENT: ${input.originalIdea?.trim() || '(none)'}
RESCUE NOTES / WHAT TO FIX: ${input.creatorNotes?.trim() || '(none)'}

CURRENT LYRICS:
${lyrics}`,
        temperature: 0.7,
        model: resolvedPrimary,
        stripFences: true,
      })
      lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)
      artifacts.cliche = lyrics
      emitArtifacts()
    }
    index++

    // Pass 3: optimize
    const optimizeIndex = index
    let title = input.title?.trim() ?? ''
    let notes = ''
    if (optimizeIndex < startIdx) {
      const optimized = artifacts.optimize_raw ?? ''
      const parsedOpt = parseOptimizeResponse(optimized)
      if (parsedOpt.lyrics.length > 0) lyrics = parsedOpt.lyrics
      if (parsedOpt.title.length > 0) title = parsedOpt.title
      if (parsedOpt.notes.length > 0) notes = parsedOpt.notes
      lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)
      updatePass(optimizeIndex, { status: 'done', output: lyrics, modelUsed: resolvedPrimary })
    } else {
      const locksBlock = LineLockService.formatLocksPromptBlock(lockedLines)
      const lockSection = locksBlock.length === 0 ? '' : `\n${locksBlock}\n`
      const detectorFlags = formatLocalCraftFlagsForPrompt(lyrics)
      const detectorSection = detectorFlags ? `\n${detectorFlags}\n` : ''
      const overlongHits = detectOverlongLines(lyrics, rescueCadence)
      const overlongBlock = formatOverlongLinesForPrompt(overlongHits, rescueCadence)
      const overlongSection = overlongBlock ? `\n${overlongBlock}\n` : ''
      const optimized = await runPass({
        index: optimizeIndex,
        system: SystemPrompts.sunoOptimizeSystem(),
        user: `Optimize rescued lyrics for Suno delivery.

${constraints}
${rescueCadenceSection}${lockSection}${detectorSection}${overlongSection}
LYRICS:
${lyrics}`,
        temperature: 0.5,
        model: resolvedPrimary,
      })
      artifacts.optimize_raw = optimized
      emitArtifacts()
      const parsedOpt = parseOptimizeResponse(optimized)
      if (parsedOpt.lyrics.length > 0) lyrics = parsedOpt.lyrics
      if (parsedOpt.title.length > 0) title = parsedOpt.title
      if (parsedOpt.notes.length > 0) notes = parsedOpt.notes
      lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)
      updatePass(optimizeIndex, { status: 'done', output: lyrics, modelUsed: resolvedPrimary })
    }
    index++

    // Pass 4: style remaster (skipped when remasterStyle is off; non-fatal if input.stylePrompt exists)
    const styleIndex = index
    const flags = resolveRescueFlags(input)
    let style = input.stylePrompt?.trim() ?? ''
    let exclude = input.excludeStyles?.trim() ?? ''
    if (!flags.remasterStyle) {
      updatePass(styleIndex, {
        status: 'done',
        output: 'Kept original Style prompt untouched.',
        modelUsed: undefined,
      })
    } else {
      try {
        const styleRaw = await runPass({
          index: styleIndex,
          system: SystemPrompts.rescueStyleSystem(),
          user: `Remaster Style + Exclude for paste-back into Suno (remix / cover / reuse).

${block}
${typeof input.targetBpm === 'number' && Number.isFinite(input.targetBpm) ? `\nTARGET TEMPO CONSTRAINT: ${Math.round(input.targetBpm)} BPM — include ${Math.round(input.targetBpm)} BPM in the Style prompt.\n` : '\nTEMPO CONSTRAINT: Always include an explicit numeric BPM (e.g., "68 BPM") appropriate for the genre and mood in the Style prompt.\n'}
RESCUED LYRICS (energy cues only — do not put story in Style):
${lyrics}`,
          temperature: 0.55,
          model: resolvedFast,
        })
        artifacts.style_raw = styleRaw
        emitArtifacts()
        const parsedStyle = parseHardenedJsonObject(styleRaw)
        if (parsedStyle) {
          const nextStyle = asString(parsedStyle.style)
          const nextExclude = sanitizeExcludeStyles(asString(parsedStyle.exclude_styles))
          if (nextStyle.length > 0) style = nextStyle
          if (nextExclude.length > 0) exclude = nextExclude
        } else if (styleRaw.trim().length > 0 && style.length === 0) {
          style = stripSurroundingCodeFences(styleRaw)
        }
        style = truncateText(sanitizeStylePrompt(style), 900)
        exclude = truncateText(sanitizeExcludeStyles(exclude), 900)
        updatePass(styleIndex, {
          status: 'done',
          output: `Style:\n${style}\n\nExclude:\n${exclude}`,
          modelUsed: resolvedFast,
        })
      } catch (err) {
        if (err instanceof PipelineCancelledError) throw err
        if (style.trim().length === 0) throw err
      }
    }

    if (notes.length === 0) {
      notes = 'Rescued lyrics — paste into Suno as a remix/cover/reuse with the remastered Style.'
    }
    const labels = constraintLabels.join(' · ')
    if (labels.length > 0 && !notes.toLowerCase().includes('constraint')) {
      notes = `${notes} Constraints: ${labels}.`
    }

    return {
      title,
      lyrics: lyrics.trim(),
      stylePrompt: style.trim(),
      excludeStyles: exclude.trim(),
      notes,
      draftingModel: resolvedPrimary,
      passArtifacts: artifacts,
      lockedLines: [...lockedLines],
    }
  }

  /**
   * Convenience helper to resume a failed or cancelled Generate/Rescue run
   * skipping already completed passes.
   */
  async retryFromFailedPass(params: {
    mode: 'generate' | 'rescue'
    passes: readonly PipelinePass[]
    existingArtifacts: Record<string, string>
    idea?: SongIdea
    rescueInput?: LyricRescueInput
    onProgress?: PassProgressCallback
    onArtifacts?: ArtifactsCallback
    primaryModel?: string
    fastModel?: string
    cancelToken?: PipelineCancellationToken
    lockedLines?: readonly LockedLine[]
  }): Promise<GenerationResult> {
    const resumeFromPassId = findRetryPassId(params.passes)
    if (params.mode === 'rescue') {
      if (!params.rescueInput) throw new Error('Missing rescue input for retry.')
      return this.rescue({
        input: params.rescueInput,
        resumeFromPassId,
        existingArtifacts: params.existingArtifacts,
        onProgress: params.onProgress,
        onArtifacts: params.onArtifacts,
        primaryModel: params.primaryModel,
        fastModel: params.fastModel,
        cancelToken: params.cancelToken,
        lockedLines: params.lockedLines,
      })
    }
    if (!params.idea) throw new Error('Missing song idea for retry.')
    return this.generate({
      idea: params.idea,
      resumeFromPassId,
      existingArtifacts: params.existingArtifacts,
      onProgress: params.onProgress,
      onArtifacts: params.onArtifacts,
      primaryModel: params.primaryModel,
      fastModel: params.fastModel,
      cancelToken: params.cancelToken,
      lockedLines: params.lockedLines,
    })
  }

  /**
   * Continue from existing scene/arc artifacts with a draft-system variant.
   * Used for A/B experiments without re-paying for scene extraction.
   */
  async generateLyricBranch(params: {
    idea: SongIdea
    scenesJson: string
    arcJson: string
    draftSystem: string
    branchLabel?: string
    lockedLines?: readonly LockedLine[]
    onProgress?: PassProgressCallback
    cancelToken?: PipelineCancellationToken
  }): Promise<GenerationResult> {
    const {
      idea,
      scenesJson,
      arcJson,
      draftSystem,
      branchLabel = 'B',
      lockedLines = [],
      onProgress,
      cancelToken,
    } = params

    const { primary } = await this.resolveModels()
    let passes: PipelinePass[] = [
      {
        id: `draft_${branchLabel}`,
        label: `Draft ${branchLabel}`,
        description: `Variant ${branchLabel} lyrics draft`,
        status: 'pending',
        output: '',
      },
      {
        id: `cliche_${branchLabel}`,
        label: `Anti-slop ${branchLabel}`,
        description: `Voice/rhyme rewrite for variant ${branchLabel}`,
        status: 'pending',
        output: '',
      },
      {
        id: `optimize_${branchLabel}`,
        label: `Optimize ${branchLabel}`,
        description: `Suno polish for variant ${branchLabel}`,
        status: 'pending',
        output: '',
      },
    ]

    const updatePass = (index: number, patch: Partial<PipelinePass>): void => {
      passes = passes.map((p, i) => (i === index ? { ...p, ...patch } : p))
      onProgress?.([...passes])
    }

    const run = async (
      index: number,
      system: string,
      user: string,
      temperature: number,
      stripFences = false,
    ): Promise<string> => {
      cancelToken?.throwIfCancelled()
      updatePass(index, { status: 'running', output: '', modelUsed: primary })
      try {
        const raw = await this.client.chat({
          system,
          user,
          temperature,
          model: primary,
          cancelToken,
          onToken: createThrottledTokenUpdater((acc) => {
            if (passes[index].status === 'running') {
              updatePass(index, { status: 'running', output: acc, modelUsed: primary })
            }
          }),
        })
        const out = stripFences ? stripMarkdownFences(raw) : raw
        updatePass(index, { status: 'done', output: out, modelUsed: primary })
        return out
      } catch (err) {
        updatePass(index, {
          status: err instanceof PipelineCancelledError ? 'cancelled' : 'failed',
          error: err instanceof Error ? err.message : String(err),
          modelUsed: primary,
        })
        throw err
      }
    }

    const ideaBlock = formatIdeaPromptBlock(idea)
    const branchCadence = resolveCadenceBudgetForIdea(idea)
    const branchCadenceBlock = formatCadenceBudgetBlock(branchCadence)
    const branchCadenceSuffix = branchCadenceBlock ? `\n\n${branchCadenceBlock}` : ''
    const locksBlock = LineLockService.formatLocksPromptBlock(lockedLines)
    const lockSuffix = locksBlock.length === 0 ? '' : `\n\n${locksBlock}`
    const voiceDetailsContext = formatVoiceAndRealDetailsBlock({
      voiceRegister: idea.voiceRegister ?? 'auto',
      realDetails: idea.realDetails,
    })
    const voiceDetailsSuffix = voiceDetailsContext ? `\n\n${voiceDetailsContext}` : ''

    let lyrics = await run(
      0,
      draftSystem,
      `${ideaBlock}\n\nSCENE BANK:\n${scenesJson}\n\nARC:\n${arcJson}`,
      0.85,
      true,
    )
    const draftFlags = formatLocalCraftFlagsForPrompt(lyrics, idea.realDetails)
    const draftFlagsSuffix = draftFlags ? `\n\n${draftFlags}` : ''
    const draftOverlong = formatOverlongLinesForPrompt(
      detectOverlongLines(lyrics, branchCadence),
      branchCadence,
    )
    const draftOverlongSuffix = draftOverlong ? `\n\n${draftOverlong}` : ''
    lyrics = await run(
      1,
      SystemPrompts.clicheRewriteSystem(),
      `Rewrite for voice, rhyme, and anti-slop:\n\n${lyrics}${draftFlagsSuffix}${draftOverlongSuffix}${branchCadenceSuffix}${voiceDetailsSuffix}\n\nSCENE BANK:\n${scenesJson}${lockSuffix}`,
      0.75,
      true,
    )
    lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)

    let title = ''
    let notes = ''
    const clicheFlags = formatLocalCraftFlagsForPrompt(lyrics, idea.realDetails)
    const clicheFlagsSuffix = clicheFlags ? `\n\n${clicheFlags}` : ''
    const clicheOverlong = formatOverlongLinesForPrompt(
      detectOverlongLines(lyrics, branchCadence),
      branchCadence,
    )
    const clicheOverlongSuffix = clicheOverlong ? `\n\n${clicheOverlong}` : ''
    const optimized = await run(
      2,
      SystemPrompts.sunoOptimizeSystem(),
      `Optimize for Suno delivery:${clicheFlagsSuffix}${clicheOverlongSuffix}${branchCadenceSuffix}${voiceDetailsSuffix}${lockSuffix}\n\n${lyrics}`,
      0.5,
      false,
    )
    const parsedOpt = parseOptimizeResponse(optimized)
    if (parsedOpt.lyrics.length > 0) lyrics = parsedOpt.lyrics
    if (parsedOpt.title.length > 0) title = parsedOpt.title
    if (parsedOpt.notes.length > 0) notes = parsedOpt.notes
    lyrics = LineLockService.restoreLockedLines(lyrics, lockedLines)

    return {
      title,
      lyrics: lyrics.trim(),
      stylePrompt: '',
      excludeStyles: '',
      notes,
      passArtifacts: {
        scenes: scenesJson,
        arc: arcJson,
        branch: branchLabel,
      },
      lockedLines: [...lockedLines],
    }
  }

  /**
   * Runs Variant B reusing Variant A's `scenes`/`arc` artifacts, compares both
   * with PromptEval, keeps the higher-scoring branch, and saves both variants.
   */
  async runAbExperiment(params: {
    idea: SongIdea
    currentResult: GenerationResult
    onProgress?: PassProgressCallback
    cancelToken?: PipelineCancellationToken
  }): Promise<AbExperimentResult> {
    const { idea, currentResult, onProgress, cancelToken } = params
    const artifacts = currentResult.passArtifacts ?? {}
    const scenesJson = artifacts.scenes ?? ''
    const arcJson = artifacts.arc ?? ''

    if (!scenesJson.trim() || !arcJson.trim()) {
      throw new Error('A/B test requires scenes and arc artifacts from a generated song.')
    }

    const branchB = await this.generateLyricBranch({
      idea,
      scenesJson,
      arcJson,
      draftSystem: SystemPrompts.draftLyricsSystemVariantB(),
      branchLabel: 'B',
      lockedLines: currentResult.lockedLines ?? [],
      onProgress,
      cancelToken,
    })

    const evalA = promptEval.evaluateResult(currentResult)
    const evalB = promptEval.evaluate({
      lyrics: branchB.lyrics,
      style: currentResult.stylePrompt,
      exclude: currentResult.excludeStyles,
    })

    const pctA = evalA.maxScore === 0 ? 0 : Math.round((evalA.score / evalA.maxScore) * 100)
    const pctB = evalB.maxScore === 0 ? 0 : Math.round((evalB.score / evalB.maxScore) * 100)
    const now = new Date().toISOString()

    const variantA: AbVariant = {
      label: 'Variant A',
      title: currentResult.title,
      lyrics: currentResult.lyrics,
      stylePrompt: currentResult.stylePrompt,
      excludeStyles: currentResult.excludeStyles,
      notes: currentResult.notes,
      evalScore: evalA.score,
      evalMaxScore: evalA.maxScore,
      evalPct: pctA,
      createdAt: now,
    }
    const variantB: AbVariant = {
      label: 'Variant B',
      title: branchB.title || currentResult.title,
      lyrics: branchB.lyrics,
      stylePrompt: currentResult.stylePrompt,
      excludeStyles: currentResult.excludeStyles,
      notes: branchB.notes,
      evalScore: evalB.score,
      evalMaxScore: evalB.maxScore,
      evalPct: pctB,
      createdAt: now,
    }

    const winner: 'A' | 'B' = evalB.score > evalA.score ? 'B' : 'A'
    const winnerVariant = winner === 'B' ? variantB : variantA
    const variants: AbVariant[] = [variantA, variantB]

    return {
      winner,
      variants,
      result: {
        ...currentResult,
        title: winnerVariant.title,
        lyrics: winnerVariant.lyrics,
        notes: `A/B winner: ${winnerVariant.label} (${winnerVariant.evalPct}% vs ${winner === 'B' ? variantA.evalPct : variantB.evalPct}%). ${winnerVariant.notes ?? ''}`.trim(),
        abVariants: variants,
      },
    }
  }

  async makeMoreSpecific(
    lyrics: string,
    options: {
      lockedLines?: readonly LockedLine[]
      feedbackContext?: string
      onToken?: TokenCallback
      cancelToken?: PipelineCancellationToken
      model?: string
    } = {},
  ): Promise<string> {
    const lockedLines = options.lockedLines ?? []
    const locksBlock = LineLockService.formatLocksPromptBlock(lockedLines)
    const fb = options.feedbackContext?.trim() ?? ''
    const parts: string[] = []
    if (locksBlock) parts.push(locksBlock)
    if (fb) parts.push(fb)
    parts.push(locksBlock || fb ? `LYRICS:\n${lyrics}` : lyrics)

    const out = await this.client.chat({
      system: SystemPrompts.makeMoreSpecificSystem(),
      user: parts.join('\n\n'),
      temperature: 0.75,
      model: options.model,
      cancelToken: options.cancelToken,
      onToken: options.onToken,
    })
    return LineLockService.restoreLockedLines(stripMarkdownFences(out), lockedLines)
  }

  async regenerateSection(params: {
    lyrics: string
    sectionTag: string
    lockedLines?: readonly LockedLine[]
    onToken?: TokenCallback
    cancelToken?: PipelineCancellationToken
    model?: string
  }): Promise<string> {
    const lockedLines = params.lockedLines ?? []
    const locksBlock = LineLockService.formatLocksPromptBlock(lockedLines)
    const user = locksBlock ? `${locksBlock}\n\nLYRICS:\n${params.lyrics}` : params.lyrics

    const out = await this.client.chat({
      system: SystemPrompts.regenerateSectionSystem(params.sectionTag),
      user,
      temperature: 0.8,
      model: params.model,
      cancelToken: params.cancelToken,
      onToken: params.onToken,
    })
    return LineLockService.restoreLockedLines(stripMarkdownFences(out), lockedLines)
  }

  async sendChat(params: {
    result: GenerationResult
    message: string
    onToken?: TokenCallback
    cancelToken?: PipelineCancellationToken
    model?: string
  }): Promise<string> {
    const contextParts = [
      params.result.title.trim() ? `TITLE: ${params.result.title.trim()}` : '',
      `STYLE:\n${params.result.stylePrompt}`,
      params.result.excludeStyles.trim() ? `EXCLUDE:\n${params.result.excludeStyles}` : '',
      `CURRENT LYRICS:\n${params.result.lyrics}`,
    ].filter(Boolean)

    return this.client.chat({
      system: SystemPrompts.refinementChatSystem(),
      user: `${contextParts.join('\n\n')}\n\nUSER: ${params.message.trim()}`,
      temperature: 0.7,
      model: params.model,
      cancelToken: params.cancelToken,
      onToken: params.onToken,
    })
  }

  async sendChatProposal(params: {
    result: GenerationResult
    message: string
    voiceRegister?: VoiceRegister
    realDetails?: string
    cadenceBudget?: CadenceBudget | null
    targetBpm?: number | null
    inspiration?: InspirationDna | null
    referenceVibes?: string
    genreLabel?: string
    styleSeed?: string
    moods?: readonly string[]
    onToken?: TokenCallback
    cancelToken?: PipelineCancellationToken
    model?: string
    systemPrompt?: string
  }): Promise<{
    reply: string
    proposedResult: GenerationResult | null
    titleSuggestions?: string[]
  }> {
    const voiceDetailsBlock = formatVoiceAndRealDetailsBlock({
      voiceRegister: params.voiceRegister,
      realDetails: params.realDetails,
    })
    const resolvedCadence =
      params.cadenceBudget !== undefined
        ? params.cadenceBudget
        : resolveCadenceBudget({
            targetBpm: params.targetBpm,
            inspiration: params.inspiration,
            referenceVibes: params.referenceVibes,
            stylePrompt: params.result.stylePrompt,
            genreLabel: params.genreLabel,
            styleSeed: params.styleSeed,
            moods: params.moods,
          })
    const cadenceBlock = formatCadenceBudgetBlock(resolvedCadence, params.result.stylePrompt)
    const overlongBlock = formatOverlongLinesForPrompt(
      detectOverlongLines(params.result.lyrics, resolvedCadence),
      resolvedCadence,
    )
    const contextParts = [
      params.result.title.trim() ? `TITLE: ${params.result.title.trim()}` : '',
      voiceDetailsBlock,
      cadenceBlock,
      overlongBlock,
      `STYLE:\n${params.result.stylePrompt}`,
      params.result.excludeStyles.trim() ? `EXCLUDE:\n${params.result.excludeStyles}` : '',
      `CURRENT LYRICS:\n${params.result.lyrics}`,
    ].filter(Boolean)

    const raw = await this.client.chat({
      system: params.systemPrompt ?? SystemPrompts.refinementChatSystem(),
      user: `${contextParts.join('\n\n')}\n\nUSER: ${params.message.trim()}`,
      temperature: 0.7,
      model: params.model,
      cancelToken: params.cancelToken,
      onToken: params.onToken,
    })

    const stripped = stripMarkdownFences(raw)
    try {
      const parsed = extractJsonObject(raw)
      const reply = asString(parsed.reply) || 'Proposed changes are ready to review.'
      const titleSuggestions = asStringList(
        parsed.title_suggestions ?? parsed.titleSuggestions ?? parsed.titles,
      ).slice(0, 5)
      const nextTitle =
        typeof parsed.title === 'string' && parsed.title.trim().length > 0
          ? parsed.title.trim()
          : params.result.title
      const nextLyrics =
        typeof parsed.lyrics === 'string' && parsed.lyrics.trim().length > 0
          ? parsed.lyrics.trim()
          : params.result.lyrics
      const nextStyle =
        typeof parsed.stylePrompt === 'string' && parsed.stylePrompt.trim().length > 0
          ? sanitizeStylePrompt(parsed.stylePrompt.trim())
          : typeof parsed.style === 'string' && parsed.style.trim().length > 0
            ? sanitizeStylePrompt(parsed.style.trim())
            : params.result.stylePrompt
      const rawExclude =
        typeof parsed.excludeStyles === 'string'
          ? parsed.excludeStyles.trim()
          : typeof parsed.exclude_styles === 'string'
            ? parsed.exclude_styles.trim()
            : null
      const sanitizedExclude = rawExclude !== null ? sanitizeExcludeStyles(rawExclude) : null
      const nextExclude =
        sanitizedExclude !== null
          ? sanitizedExclude || params.result.excludeStyles
          : params.result.excludeStyles

      const changed =
        nextTitle !== params.result.title ||
        nextLyrics !== params.result.lyrics ||
        nextStyle !== params.result.stylePrompt ||
        nextExclude !== params.result.excludeStyles ||
        titleSuggestions.length > 0

      return {
        reply,
        titleSuggestions: titleSuggestions.length > 0 ? titleSuggestions : undefined,
        proposedResult: changed
          ? {
              ...params.result,
              title: nextTitle,
              lyrics: nextLyrics,
              stylePrompt: nextStyle,
              excludeStyles: nextExclude,
            }
          : null,
      }
    } catch {
      return {
        reply: stripped,
        proposedResult: null,
      }
    }
  }

  async refineWholeSong(params: {
    result: GenerationResult
    message: string
    voiceRegister?: VoiceRegister
    realDetails?: string
    cadenceBudget?: CadenceBudget | null
    targetBpm?: number | null
    inspiration?: InspirationDna | null
    referenceVibes?: string
    genreLabel?: string
    styleSeed?: string
    moods?: readonly string[]
    onToken?: TokenCallback
    cancelToken?: PipelineCancellationToken
    model?: string
  }): Promise<{
    reply: string
    proposedResult: GenerationResult | null
    titleSuggestions?: string[]
  }> {
    return this.sendChatProposal({
      ...params,
      systemPrompt: SystemPrompts.wholeSongRefineSystem(),
    })
  }

  feedbackFor(lyrics: string): LyricFeedback {
    const syllables = SyllableAnalyzer.analyze(lyrics)
    return ClicheDetector.combineWithSyllables(lyrics, syllables)
  }
}
