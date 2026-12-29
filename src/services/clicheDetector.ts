import { kClicheFamilies } from '@/data/clicheFamilies'
import type { ClicheHit, LyricFeedback } from '@/types/tagline'

const tagRe = /^\s*\[.+\]\s*$/
const adLibOnlyRe = /^\s*\([^)]*\)\s*$/
const porchEmptyWaitingRe = /\bporch\b.*\b(empty|waiting|waited)\b|\b(empty|waiting|waited)\b.*\bporch\b/i
const iSubjectVerbRe = /^\s*["'“‘]*i\s+([a-z]+(?:'[a-z]+)?)\b/i
const nonVerbAfterI = new Set(['and', 'or', 'nor', 'but', 'versus', 'vs'])

export interface SubjectVerbRun {
  readonly sectionTag: string
  readonly startLineIndex: number
  readonly endLineIndex: number
  readonly lines: readonly string[]
}

function isISubjectVerbLine(line: string): boolean {
  const cleaned = line.replace(/\([^)]*\)/g, ' ').trim()
  if (!cleaned) return false
  const match = iSubjectVerbRe.exec(cleaned)
  if (!match) return false
  const secondWord = match[1].toLowerCase()
  return !nonVerbAfterI.has(secondWord)
}

/**
 * Flags runs of 3+ consecutive lyric lines within a section starting with "I " + verb
 * (classic AI diary narration: "I straightened... / I turned... / I held...").
 */
export function detectConsecutiveSubjectVerbLines(lyrics: string): SubjectVerbRun[] {
  const lines = lyrics.split('\n')
  const runs: SubjectVerbRun[] = []
  let currentSection = '[Song]'
  let runStart = -1
  let runLines: string[] = []
  let runEnd = -1

  const flush = (): void => {
    if (runLines.length >= 3) {
      runs.push({
        sectionTag: currentSection,
        startLineIndex: runStart,
        endLineIndex: runEnd,
        lines: [...runLines],
      })
    }
    runStart = -1
    runEnd = -1
    runLines = []
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (tagRe.test(trimmed)) {
      flush()
      currentSection = trimmed
      continue
    }
    if (trimmed.length === 0 || adLibOnlyRe.test(trimmed)) {
      continue
    }
    if (isISubjectVerbLine(trimmed)) {
      if (runStart === -1) runStart = i + 1
      runEnd = i + 1
      runLines.push(trimmed)
    } else {
      flush()
    }
  }
  flush()
  return runs
}

/**
 * Formats local cliché/prop-closet hits and "I + verb" diary chains into a compact
 * cleanup prompt block for anti-slop and optimize passes.
 */
export function formatLocalCraftFlagsForPrompt(
  lyrics: string,
  userSuppliedText?: string,
): string {
  const suppliedLower = (userSuppliedText ?? '').toLowerCase()
  const hits = ClicheDetector.scan(lyrics).filter((h) => {
    if (!suppliedLower) return true
    return !suppliedLower.includes(h.term.toLowerCase())
  })
  const subjectVerbRuns = detectConsecutiveSubjectVerbLines(lyrics)

  if (hits.length === 0 && subjectVerbRuns.length === 0) return ''

  const lines: string[] = ['LOCAL DETECTOR FLAGS IN CURRENT DRAFT (MUST FIX):']
  if (hits.length > 0) {
    lines.push('Flagged clichés / Tier-2 AI breakup props:')
    for (const h of hits.slice(0, 12)) {
      lines.push(`- Line ${h.lineIndex} [${h.familyLabel}] "${h.term}" → "${h.line}"`)
    }
    lines.push(
      'Swap rule: do NOT replace a flagged cliché with another Tier-2 domestic breakup prop (window glass, screen door, empty chair, cold sheets, coffee mug, phone face-down, clenched jaw, ghost/chapter) unless explicitly supplied by the user. Replace with human history, timeframes, spoken dialogue, consequences, or embarrassingly real behavior.',
    )
  }
  if (subjectVerbRuns.length > 0) {
    lines.push(
      'Flagged "I + verb" diary narration chains (3+ consecutive lines starting with "I " + verb — rewrite openings using timeframes, fragments, "You...", quoted dialogue, present-tense truths, or physical sensations):',
    )
    for (const run of subjectVerbRuns) {
      lines.push(
        `- ${run.sectionTag} lines ${run.startLineIndex}–${run.endLineIndex}: ${run.lines.map((l) => `"${l}"`).join(' / ')}`,
      )
    }
  }
  return lines.join('\n')
}

/**
 * Local scan for overused cliché families (Tier-1 classic/AI pastiche + Tier-2 breakup props)
 * and consecutive "I + verb" diary narration runs.
 */
export const ClicheDetector = {
  scan(lyrics: string): ClicheHit[] {
    const lines = lyrics.split('\n')
    const hits: ClicheHit[] = []

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (tagRe.test(line) || line.trim().length === 0) continue
      const lower = line.toLowerCase()
      let matchedPorchProp = false

      for (const family of kClicheFamilies) {
        for (const term of family.terms) {
          if (lower.includes(term.toLowerCase())) {
            if (term.toLowerCase().includes('porch')) {
              matchedPorchProp = true
            }
            hits.push({
              term,
              familyLabel: family.label,
              line: line.trim(),
              lineIndex: i + 1,
            })
          }
        }
      }

      if (!matchedPorchProp && porchEmptyWaitingRe.test(line)) {
        hits.push({
          term: 'porch (empty/waiting)',
          familyLabel: 'Tier-2 AI breakup props (window / door / porch / bed)',
          line: line.trim(),
          lineIndex: i + 1,
        })
      }
    }
    return hits
  },

  detectConsecutiveSubjectVerbLines,

  combineWithSyllables(lyrics: string, syllableFeedback: LyricFeedback): LyricFeedback {
    return {
      clicheHits: this.scan(lyrics),
      syllableNotes: syllableFeedback.syllableNotes,
      sectionSummaries: syllableFeedback.sectionSummaries,
    }
  },
} as const
