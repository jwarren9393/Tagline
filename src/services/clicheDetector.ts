import { kClicheFamilies } from '@/data/clicheFamilies'
import type { ClicheHit, LyricFeedback } from '@/types/tagline'

const tagRe = /^\s*\[.+\]\s*$/

/**
 * Local scan for overused cliché families in lyrics.
 */
export const ClicheDetector = {
  scan(lyrics: string): ClicheHit[] {
    const lines = lyrics.split('\n')
    const hits: ClicheHit[] = []

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (tagRe.test(line) || line.trim().length === 0) continue
      const lower = line.toLowerCase()

      for (const family of kClicheFamilies) {
        for (const term of family.terms) {
          if (lower.includes(term.toLowerCase())) {
            hits.push({
              term,
              familyLabel: family.label,
              line: line.trim(),
              lineIndex: i + 1,
            })
          }
        }
      }
    }
    return hits
  },

  combineWithSyllables(lyrics: string, syllableFeedback: LyricFeedback): LyricFeedback {
    return {
      clicheHits: this.scan(lyrics),
      syllableNotes: syllableFeedback.syllableNotes,
      sectionSummaries: syllableFeedback.sectionSummaries,
    }
  },
} as const
