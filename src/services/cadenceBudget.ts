import { getDetectedDnaBpm, resolveDnaBorrow } from '@/services/inspirationDnaService'
import { SyllableAnalyzer } from '@/services/syllableAnalyzer'
import type { InspirationDna, LyricRescueInput, SongIdea } from '@/types/tagline'

export type CadenceTier = 'slow_ballad' | 'mid_tempo' | 'upbeat' | 'fast_rap'
export type BpmSource = 'target' | 'dna' | 'style' | 'none'

export interface ResolvedBpm {
  readonly bpm: number | null
  readonly source: BpmSource
}

export interface CadenceBudget {
  readonly tier: CadenceTier
  readonly label: string
  readonly bpm: number | null
  readonly bpmSource: BpmSource
  readonly targetMin: number | null
  readonly targetMax: number | null
  readonly hardCeiling: number | null
  readonly isRapOrSpoken: boolean
  readonly guidance: string
  readonly styleSummary: string
  readonly grooveCues: readonly string[]
}

export interface OverlongLineHit {
  readonly lineNumber: number
  readonly sectionTag: string | null
  readonly text: string
  readonly syllables: number
  readonly ceiling: number
}

const MIN_BPM = 30
const MAX_BPM = 260

const SECTION_TAG_RE = /^\s*\[.+\]\s*$/
const BPM_PARSE_RE = /\b(\d{2,3}(?:\.\d+)?)\s*bpm\b/i

const RAP_OR_SPOKEN_RE =
  /\b(hip[\s-]?hop|rap|trap|drill|grime|boom[\s-]?bap|spoken[\s-]?word|freestyle|cypher|mumble[\s-]?rap|conscious[\s-]?rap)\b/i

const GROOVE_CUE_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: '6/8 sway', re: /\b6\/8\s*(?:sway|feel|time|groove|shuffle)?\b/i },
  { label: '3/4 waltz', re: /\b3\/4\s*(?:waltz|time|feel|sway)?\b/i },
  { label: 'half-time', re: /\bhalf[\s-]?time\b/i },
  { label: 'double-time', re: /\bdouble[\s-]?time\b/i },
  { label: 'four-on-the-floor', re: /\bfour[\s-]?on[\s-]?the[\s-]?floor\b/i },
  { label: 'ballad', re: /\bballad\b/i },
  { label: 'slow jam', re: /\bslow[\s-]?jam\b/i },
  { label: 'swung groove', re: /\b(?:swung|swing|shuffle(?:d)?)\b/i },
  { label: 'two-step', re: /\btwo[\s-]?step\b/i },
  { label: 'boom-bap', re: /\bboom[\s-]?bap\b/i },
  { label: 'syncopated', re: /\bsyncopat(?:ed|ion)\b/i },
  { label: 'rubato / free time', re: /\b(?:rubato|free[\s-]?time)\b/i },
  { label: 'stripped back', re: /\b(?:stripped[\s-]?back|sparse|minimal|unplugged|intimate)\b/i },
  { label: 'gospel', re: /\bgospel\b/i },
  { label: 'soul', re: /\bsoul(?:ful)?\b/i },
  { label: 'blues', re: /\bblues(?:y)?\b/i },
  { label: 'R&B', re: /\br\s*&\s*b\b|\brnb\b/i },
  { label: 'melisma / vocal runs', re: /\b(?:melismas?|melismatic|vocal runs?|runs?)\b/i },
  { label: 'driving groove', re: /\bdriving\b/i },
  { label: 'laid-back pocket', re: /\b(?:laid[\s-]?back|behind the beat|in the pocket|pocket)\b/i },
]

function normalizeBpm(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  if (rounded < MIN_BPM || rounded > MAX_BPM) return null
  return rounded
}

/**
 * Parses an explicit numeric BPM (e.g. "64 BPM", "68 bpm", "120bpm") from freeform style text.
 */
export function parseBpmFromText(text: string | null | undefined): number | null {
  if (!text || !text.trim()) return null
  const match = BPM_PARSE_RE.exec(text)
  if (!match) return null
  return normalizeBpm(Number(match[1]))
}

/**
 * Extracts concise groove / feel descriptors from genre, reference vibes, or Style text.
 */
export function extractGrooveFeelCues(text: string | null | undefined): string[] {
  if (!text || !text.trim()) return []
  const cues: string[] = []
  const seen = new Set<string>()
  for (const item of GROOVE_CUE_PATTERNS) {
    if (item.re.test(text) && !seen.has(item.label)) {
      seen.add(item.label)
      cues.push(item.label)
    }
  }
  return cues
}

export interface ResolveBpmParams {
  targetBpm?: number | null
  inspiration?: InspirationDna | null
  referenceVibes?: string | null
  originalStyle?: string | null
  stylePrompt?: string | null
}

/**
 * Resolves effective BPM in strict priority order:
 *   1. explicit `targetBpm`
 *   2. borrowed `Inspiration DNA` BPM (only when `borrow.tempoBpm` is enabled)
 *   3. BPM parsed from `referenceVibes` / `originalStyle` / generated `stylePrompt`
 */
export function resolveEffectiveBpm(params: ResolveBpmParams): ResolvedBpm {
  const explicit = normalizeBpm(params.targetBpm)
  if (explicit !== null) {
    return { bpm: explicit, source: 'target' }
  }

  if (params.inspiration) {
    const borrow = resolveDnaBorrow(params.inspiration)
    if (borrow.tempoBpm) {
      const dnaBpm = normalizeBpm(getDetectedDnaBpm(params.inspiration))
      if (dnaBpm !== null) {
        return { bpm: dnaBpm, source: 'dna' }
      }
    }
  }

  const textCandidates = [params.referenceVibes, params.originalStyle, params.stylePrompt]
  for (const candidate of textCandidates) {
    const parsed = parseBpmFromText(candidate)
    if (parsed !== null) {
      return { bpm: parsed, source: 'style' }
    }
  }

  return { bpm: null, source: 'none' }
}

export interface ResolveCadenceBudgetParams extends ResolveBpmParams {
  genreLabel?: string | null
  styleSeed?: string | null
  moods?: readonly string[]
}

/**
 * Computes a deterministic CadenceBudget from resolved BPM and genre/style cues.
 * Handles rap/hip-hop/spoken-word exceptions with pocket-aware phrasing guidance
 * instead of forcing ultra-short ballad line lengths.
 * Returns null only when no BPM is known and the track is not rap/hip-hop/spoken-word.
 */
export function resolveCadenceBudget(params: ResolveCadenceBudgetParams): CadenceBudget | null {
  const resolved = resolveEffectiveBpm(params)
  const styleParts = [
    params.genreLabel,
    params.styleSeed,
    params.referenceVibes,
    params.originalStyle,
    params.stylePrompt,
  ]
    .map((p) => (p ?? '').trim())
    .filter(Boolean)
  const styleSummary = styleParts.join(' · ')
  const grooveCues = extractGrooveFeelCues(
    [styleSummary, ...(params.moods ?? [])].filter(Boolean).join(' '),
  )
  const isRapOrSpoken = RAP_OR_SPOKEN_RE.test(styleSummary)

  if (isRapOrSpoken) {
    return {
      tier: 'fast_rap',
      label: 'Pocket-aware rap / spoken',
      bpm: resolved.bpm,
      bpmSource: resolved.source,
      targetMin: null,
      targetMax: null,
      hardCeiling: null,
      isRapOrSpoken: true,
      guidance:
        'Use pocket-aware rhythmic phrasing synced to the groove (internal rhymes, crisp breath resets, varied bar density) instead of forcing ultra-short ballad lines.',
      styleSummary,
      grooveCues,
    }
  }

  if (resolved.bpm === null) {
    return null
  }

  const bpm = resolved.bpm

  if (bpm <= 74) {
    return {
      tier: 'slow_ballad',
      label: 'Slow ballad',
      bpm,
      bpmSource: resolved.source,
      targetMin: 5,
      targetMax: 8,
      hardCeiling: 10,
      isRapOrSpoken: false,
      guidance:
        'Leave generous breathing room: short breath phrases (5–8 syllables), open vowels on sustained notes, and space for vocal runs/melisma. Never cram 12–16 word prose sentences onto slow bars.',
      styleSummary,
      grooveCues,
    }
  }

  if (bpm <= 104) {
    return {
      tier: 'mid_tempo',
      label: 'Mid-tempo',
      bpm,
      bpmSource: resolved.source,
      targetMin: 7,
      targetMax: 10,
      hardCeiling: 13,
      isRapOrSpoken: false,
      guidance:
        'Keep lines relaxed and groove-locked (~7–10 syllables per line) with clean breath pauses and even section meter.',
      styleSummary,
      grooveCues,
    }
  }

  if (bpm <= 128) {
    return {
      tier: 'upbeat',
      label: 'Upbeat',
      bpm,
      bpmSource: resolved.source,
      targetMin: 8,
      targetMax: 12,
      hardCeiling: 15,
      isRapOrSpoken: false,
      guidance:
        'Aim for buoyant, singable momentum (~8–12 syllables per line) so phrases ride the beat cleanly without tongue-twisting.',
      styleSummary,
      grooveCues,
    }
  }

  return {
    tier: 'fast_rap',
    label: 'Fast / driving',
    bpm,
    bpmSource: resolved.source,
    targetMin: null,
    targetMax: null,
    hardCeiling: null,
    isRapOrSpoken: false,
    guidance:
      'Use pocket-aware phrasing synced to the upbeat pulse or half-time feel (clear stress points, snappy line endings, natural breath gaps) rather than forcing ultra-short ballad lines.',
    styleSummary,
    grooveCues,
  }
}

export function resolveCadenceBudgetForIdea(
  idea: SongIdea,
  generatedStylePrompt?: string,
): CadenceBudget | null {
  return resolveCadenceBudget({
    targetBpm: idea.targetBpm,
    inspiration: idea.inspiration,
    referenceVibes: idea.referenceVibes,
    stylePrompt: generatedStylePrompt,
    genreLabel: idea.genre?.label,
    styleSeed: idea.genre?.styleSeed,
    moods: idea.moods,
  })
}

export function resolveCadenceBudgetForRescue(
  input: LyricRescueInput,
  fallbackTargetBpm?: number | null,
  generatedStylePrompt?: string,
): CadenceBudget | null {
  return resolveCadenceBudget({
    targetBpm: input.targetBpm ?? fallbackTargetBpm ?? null,
    originalStyle: input.stylePrompt,
    stylePrompt: generatedStylePrompt,
  })
}

/**
 * Scans lyrics for lines exceeding `budget.hardCeiling`.
 * Skips blank lines, `[Section]` headers, and `(ad-lib-only)` lines.
 * Returns 1-indexed line numbers, text, and syllable counts.
 */
export function detectOverlongLines(
  lyrics: string,
  budget: CadenceBudget | null | undefined,
): OverlongLineHit[] {
  if (!budget || budget.hardCeiling === null) return []
  const ceiling = budget.hardCeiling
  const lines = lyrics.split('\n')
  const hits: OverlongLineHit[] = []
  let currentSection: string | null = null

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (SECTION_TAG_RE.test(trimmed)) {
      currentSection = trimmed
      continue
    }
    if (SyllableAnalyzer.isAdLibOnlyLine(trimmed)) continue
    const syllables = SyllableAnalyzer.countLine(trimmed)
    if (syllables > ceiling) {
      hits.push({
        lineNumber: i + 1,
        sectionTag: currentSection,
        text: trimmed,
        syllables,
        ceiling,
      })
    }
  }
  return hits
}

/**
 * Formats a concise, unambiguous prompt block describing the song's effective tempo,
 * groove cues, and syllable budget.
 */
export function formatCadenceBudgetBlock(
  budget: CadenceBudget | null | undefined,
  styleSummary?: string,
): string {
  const effectiveStyle = (styleSummary ?? budget?.styleSummary ?? '').trim()
  const grooveCues =
    budget?.grooveCues && budget.grooveCues.length > 0
      ? budget.grooveCues
      : extractGrooveFeelCues(effectiveStyle)

  if (!budget && grooveCues.length === 0 && !effectiveStyle) return ''

  const lines: string[] = ['TEMPO, GROOVE & SYLLABLE BUDGET:']

  if (budget) {
    const bpmText =
      budget.bpm !== null
        ? `${budget.bpm} BPM (${budget.label}${budget.bpmSource === 'dna' ? ', borrowed DNA' : budget.bpmSource === 'style' ? ', from style' : ''})`
        : `${budget.label}`
    lines.push(`- Effective tempo: ${bpmText}`)

    if (budget.targetMin !== null && budget.targetMax !== null && budget.hardCeiling !== null) {
      lines.push(
        `- Syllable budget: ${budget.targetMin}–${budget.targetMax} syllables/line (hard flag ceiling: ${budget.hardCeiling}).`,
      )
    } else {
      lines.push('- Syllable budget: pocket-aware (match rhythmic bar feel; avoid ballad compression).')
    }

    lines.push(`- Phrasing rule: ${budget.guidance}`)
  }

  if (grooveCues.length > 0) {
    lines.push(`- Groove / feel cues: ${grooveCues.join(', ')}`)
  }
  if (effectiveStyle) {
    lines.push(`- Style context: ${effectiveStyle.slice(0, 400)}`)
  }

  lines.push(
    '- Preservation rule: trim or split wordy sentences into singable breath phrases WITHOUT sanitizing raw human voice or altering quoted realDetails / protected anchor lines verbatim.',
  )
  return lines.join('\n')
}

/**
 * Formats locally flagged overlong lines so the optimize pass trims or splits them
 * cleanly without flattening voice or touching protected quotes.
 */
export function formatOverlongLinesForPrompt(
  hits: readonly OverlongLineHit[],
  budget: CadenceBudget | null | undefined,
): string {
  if (hits.length === 0 || !budget || budget.hardCeiling === null) return ''
  const targetRange =
    budget.targetMin !== null && budget.targetMax !== null
      ? `${budget.targetMin}–${budget.targetMax}`
      : `≤${budget.hardCeiling}`
  const bpmPart = budget.bpm !== null ? ` for ${budget.bpm} BPM` : ''

  const lines: string[] = [
    `OVERLONG LINES FOR TEMPO (exceeds ${budget.hardCeiling}-syllable ceiling${bpmPart} — target ~${targetRange} syl/line):`,
  ]
  for (const hit of hits.slice(0, 14)) {
    const loc = hit.sectionTag ? `${hit.sectionTag} line ${hit.lineNumber}` : `Line ${hit.lineNumber}`
    lines.push(`- ${loc} (~${hit.syllables} syl): "${hit.text}"`)
  }
  lines.push(
    'Trim filler or split each flagged line into two short, singable breath phrases with open vowels — keep raw human voice intact and NEVER alter quoted realDetails / protected anchor lines.',
  )
  return lines.join('\n')
}

/**
 * Lightweight one-line helper label for IntakeForms BPM UI.
 */
export function formatCadenceHintChip(budget: CadenceBudget | null | undefined): string | null {
  if (!budget) return null
  if (budget.isRapOrSpoken) {
    return 'Rap / spoken · pocket-led phrasing'
  }
  if (budget.targetMin !== null && budget.targetMax !== null) {
    return `${budget.label} · ~${budget.targetMin}–${budget.targetMax} syl/line`
  }
  return `${budget.label} · pocket-led phrasing`
}
