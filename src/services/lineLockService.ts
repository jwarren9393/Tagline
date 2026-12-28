import { normalizedLockSection, type LockedLine } from '@/types/tagline'

export interface LyricLineInfo {
  readonly lineIndex: number
  readonly text: string
  readonly sectionTag: string
  readonly sectionLineIndex: number
  readonly isTag: boolean
  readonly isEmpty: boolean
}

function normalize(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

function similarity(a: string, b: string): number {
  const wa = new Set(normalize(a).split(' ').filter((w) => w.length > 0))
  const wb = new Set(normalize(b).split(' ').filter((w) => w.length > 0))
  if (wa.size === 0 || wb.size === 0) return 0
  let inter = 0
  for (const w of wa) {
    if (wb.has(w)) inter++
  }
  const union = wa.size + wb.size - inter
  return union === 0 ? 0 : inter / union
}

/**
 * Parses lyric lines with section context, formats lock constraints for LLM
 * prompts, and restores any locked lines that drifted during an LLM rewrite.
 */
export const LineLockService = {
  tagRe: /^\s*\[.+\]\s*$/,

  parseLines(lyrics: string): LyricLineInfo[] {
    const rawLines = lyrics.split('\n')
    const out: LyricLineInfo[] = []
    let currentTag = ''
    let sectionLineIdx = 0

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i]
      const trimmed = line.trim()
      if (trimmed.length === 0) {
        out.push({
          lineIndex: i,
          text: line,
          sectionTag: currentTag,
          sectionLineIndex: -1,
          isTag: false,
          isEmpty: true,
        })
        continue
      }
      if (this.tagRe.test(trimmed)) {
        currentTag = trimmed
        sectionLineIdx = 0
        out.push({
          lineIndex: i,
          text: line,
          sectionTag: currentTag,
          sectionLineIndex: -1,
          isTag: true,
          isEmpty: false,
        })
        continue
      }
      out.push({
        lineIndex: i,
        text: line,
        sectionTag: currentTag,
        sectionLineIndex: sectionLineIdx,
        isTag: false,
        isEmpty: false,
      })
      sectionLineIdx++
    }
    return out
  },

  formatLocksPromptBlock(locks: readonly LockedLine[]): string {
    if (locks.length === 0) return ''
    const out = [
      'LOCKED LINES (MANDATORY — keep these exact lines verbatim, ' +
        'word-for-word, inside their sections):',
    ]
    for (const lock of locks) {
      const sec = lock.sectionTag.trim().length === 0 ? '(Song)' : lock.sectionTag.trim()
      out.push(`- ${sec} "${lock.text.trim()}"`)
    }
    return out.join('\n')
  },

  /**
   * Ensures every LockedLine appears verbatim in rewrittenLyrics.
   * If a locked line drifted or was paraphrased, restores it in its section.
   */
  restoreLockedLines(rewrittenLyrics: string, locks: readonly LockedLine[]): string {
    if (locks.length === 0 || rewrittenLyrics.trim().length === 0) {
      return rewrittenLyrics
    }

    const lines = rewrittenLyrics.split('\n')
    for (const lock of locks) {
      const target = lock.text.trim()
      if (target.length === 0) continue

      const parsed = this.parseLines(lines.join('\n'))
      const normTarget = normalize(target)

      // 1. Already present verbatim (or only whitespace/case drift)?
      let exactFound = false
      let normMatchIdx = -1
      for (const info of parsed) {
        if (info.isTag || info.isEmpty) continue
        if (info.text.trim() === target) {
          exactFound = true
          break
        }
        if (normMatchIdx === -1 && normalize(info.text) === normTarget) {
          normMatchIdx = info.lineIndex
        }
      }
      if (exactFound) continue
      if (normMatchIdx !== -1) {
        lines[normMatchIdx] = target
        continue
      }

      // 2. Search within the matching section tag first.
      const normSec = normalizedLockSection(lock)
      const sectionLines = parsed.filter(
        (l) =>
          !l.isTag &&
          !l.isEmpty &&
          (normSec.length === 0 || l.sectionTag.trim().toLowerCase() === normSec),
      )

      if (sectionLines.length > 0) {
        // Prefer highest word-overlap candidate if reasonably similar, else
        // fall back to sectionLineIndex.
        let best: LyricLineInfo | null = null
        let bestScore = 0
        for (const cand of sectionLines) {
          const score = similarity(target, cand.text.trim())
          if (score > bestScore) {
            bestScore = score
            best = cand
          }
        }
        if (best !== null && bestScore >= 0.35) {
          lines[best.lineIndex] = target
          continue
        }
        if (lock.sectionLineIndex >= 0 && lock.sectionLineIndex < sectionLines.length) {
          lines[sectionLines[lock.sectionLineIndex].lineIndex] = target
          continue
        }
        // Append after last line of that section.
        lines.splice(sectionLines[sectionLines.length - 1].lineIndex + 1, 0, target)
        continue
      }

      // 3. Fallback: if global lineIndex is valid and non-tag, restore there.
      if (
        lock.lineIndex >= 0 &&
        lock.lineIndex < lines.length &&
        !this.tagRe.test(lines[lock.lineIndex].trim()) &&
        lines[lock.lineIndex].trim().length > 0
      ) {
        lines[lock.lineIndex] = target
      }
    }
    return lines.join('\n')
  },
} as const
