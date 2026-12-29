export type CharGaugeLevel = 'normal' | 'warning' | 'overLimit'

export interface SunoCharGauge {
  readonly length: number
  readonly limit: number
  readonly level: CharGaugeLevel
  readonly label: string
}

/**
 * Live character-limit thresholds for Suno Custom Mode / Studio fields.
 */
export const SunoLimits = {
  styleLimit: 1000,
  styleSafetyRail: 900,
  excludeLimit: 1000,
  excludeSafetyRail: 900,
  lyricsLimit: 5000,
  lyricsWarnAt: 4200,

  evaluateStyle(text: string): SunoCharGauge {
    return this.evaluate(text, this.styleLimit, this.styleSafetyRail)
  },

  evaluateExclude(text: string): SunoCharGauge {
    return this.evaluate(text, this.excludeLimit, this.excludeSafetyRail)
  },

  evaluateLyrics(text: string): SunoCharGauge {
    return this.evaluate(text, this.lyricsLimit, this.lyricsWarnAt)
  },

  evaluate(text: string, limit: number, warnAt: number): SunoCharGauge {
    const length = text.length
    let level: CharGaugeLevel
    if (length > limit) {
      level = 'overLimit'
    } else if (length >= warnAt) {
      level = 'warning'
    } else {
      level = 'normal'
    }
    return {
      length,
      limit,
      level,
      label: `${length} / ${limit}`,
    }
  },
} as const

const LEAKED_LYRIC_CRAFT_EXCLUDE_PATTERNS: readonly RegExp[] = [
  /\bclich[eé]s?\b/i,
  /\boverwrought\s+melodrama\b/i,
  /\bmelodrama\b/i,
  /\bmelodramatic\s+lyrics?\b/i,
  /\boverwrought\s+lyrics?\b/i,
  /\blyrics\b/i,
  /\blyric[\s-]+(?:craft|filler|pastiche|writing|clich[eé]s?)\b/i,
  /\bmetaphors?\b/i,
  /\bsimiles?\b/i,
  /\bprop[\s-]*(?:list|inventories|inventory)\b/i,
  /\bbreakup\s+(?:props?|imagery)\b/i,
  /\b(?:forced|clunky|predictable|nursery[\s-]*)rhymes?\b/i,
  /\bnursery[\s-]*rhyme\s+couplets?\b/i,
  /\bpurple\s+prose\b/i,
  /\bai[\s-]*(?:slop|pastiche)\b/i,
  /\bdiary\s+narration\b/i,
  /\b(?:filler\s+lines?|pad\s+repeats?|overused\s+tropes?|wordy\s+verses?)\b/i,
]

/**
 * Strips leaked lyric-craft / content terms (e.g. "cliché metaphors", "overwrought melodrama",
 * "explicit lyrics", "prop-list filler", "cheesy lyrics") from LLM-proposed Exclude Styles
 * while preserving all sonic, genre, vocal-style, instrumentation, and production/mix tags.
 */
export function sanitizeExcludeStyles(raw: string): string {
  if (!raw || !raw.trim()) return ''
  const parts = raw
    .split(/[,\n;]+/)
    .map((part) => part.trim().replace(/^[-*•]\s*/, '').trim())
    .filter((part) => part.length > 0)

  const seen = new Set<string>()
  const kept: string[] = []
  for (const item of parts) {
    if (LEAKED_LYRIC_CRAFT_EXCLUDE_PATTERNS.some((re) => re.test(item))) {
      continue
    }
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(item)
  }
  return kept.join(', ')
}

const TRACK_DURATION_TOKEN_RE =
  /(?:(?:track\s+)?(?:duration|length|runtime)\s*:?\s*(?:~?\d{1,4}\s*(?:sec(?:ond)?s?|s)|~?\d{1,2}:[0-5]\d))|(?:(?<![\w'’:])~?\d{1,4}\s*sec(?:ond)?s?\b)|(?:(?<![\w'’:])~?(?!(?:19|20)\d0s\b)(?![1-9]0s\b)\d{2,4}\s*s\b)|(?:(?<![\w/:])~?\d{1,2}:[0-5]\d(?![\w/:]))/gi

/**
 * Strips standalone track-duration tokens (e.g. `285s`, `240 sec`, `240 seconds`,
 * `4:45`, `duration: 285s`) from generated Suno Style Prompts while preserving
 * BPM (`60 BPM`), eras/decades (`90s`, `1980s`, `2000s`), time signatures (`4/4`),
 * genre, and vocal descriptors. Cleans up dangling punctuation and whitespace.
 */
export function sanitizeStylePrompt(raw: string): string {
  if (!raw || !raw.trim()) return ''
  return raw
    .replace(TRACK_DURATION_TOKEN_RE, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s*,\s*(?:,\s*)+/g, ', ')
    .replace(/\s*;\s*(?:;\s*)+/g, '; ')
    .replace(/\s*·\s*(?:·\s*)+/g, ' · ')
    .replace(/\s*,\s*;/g, ';')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;·-]+|[\s,;·-]+$/g, '')
    .replace(/\s+,/g, ',')
    .replace(/,(?=\S)/g, ', ')
    .trim()
}
