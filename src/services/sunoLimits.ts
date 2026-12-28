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
