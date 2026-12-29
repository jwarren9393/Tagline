import {
  createSectionSyllableSummary,
  type LyricFeedback,
  type SectionSyllableSummary,
} from '@/types/tagline'

export interface LineSyllableInfo {
  readonly syllables: number
  readonly isOutlier: boolean
}

const tagRe = /^\s*\[.+\]\s*$/
const parenRe = /\([^)]*\)/g
const nonWordRe = /[^a-zA-Z']+/

/**
 * Heuristic English syllable estimator + per-section consistency notes.
 */
export const SyllableAnalyzer = {
  countWord(word: string): number {
    let w = word.toLowerCase().replace(/[^a-z]/g, '')
    if (w.length === 0) return 0
    if (w.length <= 2) return 1

    w = w.replace(/e$/, '')
    w = w.replace(/[^laeiouy]es$/, '')
    w = w.replace(/[^laeiouy]ed$/, '')

    const matches = w.match(/[aeiouy]{1,2}/g)
    let count = matches ? matches.length : 0
    if (count === 0) count = 1
    return count
  },

  isAdLibOnlyLine(line: string): boolean {
    const trimmed = line.trim()
    if (trimmed.length === 0) return false
    const withoutParens = trimmed.replace(parenRe, ' ').replace(/[^\w\s']/g, ' ').trim()
    return withoutParens.length === 0
  },

  countLine(line: string): number {
    const cleaned = line.replace(parenRe, ' ').replace(/[^\w\s']/g, ' ')
    const words = cleaned.split(nonWordRe).filter((w) => w.trim().length > 0)
    return words.reduce((sum, w) => sum + this.countWord(w), 0)
  },

  hasAnalyzableLyrics(lyrics: string): boolean {
    for (const raw of lyrics.split('\n')) {
      const line = raw.trim()
      if (line.length === 0) continue
      if (tagRe.test(line)) continue
      if (this.isAdLibOnlyLine(line)) continue
      if (this.countLine(line) > 0) return true
    }
    return false
  },

  analyze(lyrics: string): LyricFeedback {
    const lines = lyrics.split('\n')
    const sections: SectionSyllableSummary[] = []
    const notes: string[] = []

    let currentTag: string | null = null
    let currentCounts: number[] = []

    const flush = (): void => {
      if (currentTag === null || currentCounts.length === 0) {
        currentCounts = []
        return
      }
      const min = currentCounts.reduce((a, b) => (a < b ? a : b))
      const max = currentCounts.reduce((a, b) => (a > b ? a : b))
      const avg = currentCounts.reduce((a, b) => a + b, 0) / currentCounts.length
      const summary = createSectionSyllableSummary({
        tag: currentTag,
        lineCounts: currentCounts,
        min,
        max,
        avg,
      })
      sections.push(summary)
      if (summary.isInconsistent) {
        notes.push(
          `${summary.tag}: syllable spread ${summary.min}–${summary.max} ` +
            `(avg ${summary.avg.toFixed(1)}). Aim tighter.`,
        )
      }
      for (let i = 0; i < currentCounts.length; i++) {
        if (currentCounts[i] > 16) {
          notes.push(
            `${summary.tag} line ${i + 1}: ~${currentCounts[i]} syllables ` +
              '(may rush on Suno).',
          )
        }
      }
      currentCounts = []
    }

    for (const raw of lines) {
      const line = raw.trimEnd()
      if (line.trim().length === 0) continue
      if (tagRe.test(line)) {
        flush()
        currentTag = line.trim()
        continue
      }
      if (currentTag === null) continue
      if (this.isAdLibOnlyLine(line)) continue
      const count = this.countLine(line)
      if (count === 0) continue
      currentCounts.push(count)
    }
    flush()

    return {
      clicheHits: [],
      syllableNotes: notes,
      sectionSummaries: sections,
    }
  },

  /**
   * Per-line syllable counts and deviation flags for inline editor display.
   */
  analyzeLines(lyrics: string): Map<number, LineSyllableInfo> {
    const lines = lyrics.split('\n')
    const result = new Map<number, LineSyllableInfo>()

    let currentIndices: number[] = []
    let currentCounts: number[] = []

    const flush = (): void => {
      if (currentCounts.length === 0) {
        currentIndices = []
        currentCounts = []
        return
      }
      const sorted = [...currentCounts].sort((a, b) => a - b)
      const mid = Math.floor(sorted.length / 2)
      const median =
        sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
      for (let i = 0; i < currentIndices.length; i++) {
        const c = currentCounts[i]
        const outlier = c > 16 || (currentCounts.length >= 2 && Math.abs(c - median) > 2.5)
        result.set(currentIndices[i], { syllables: c, isOutlier: outlier })
      }
      currentIndices = []
      currentCounts = []
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trimEnd()
      if (line.trim().length === 0) continue
      if (tagRe.test(line)) {
        flush()
        continue
      }
      if (this.isAdLibOnlyLine(line)) continue
      const count = this.countLine(line)
      if (count === 0) continue
      currentIndices.push(i)
      currentCounts.push(count)
    }
    flush()
    return result
  },
} as const
