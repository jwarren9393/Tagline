export type DiffLineKind = 'same' | 'added' | 'removed'

export interface DiffLine {
  readonly kind: DiffLineKind
  readonly text: string
  readonly beforeLine?: number
  readonly afterLine?: number
}

export interface LyricSectionBlock {
  readonly tag: string
  readonly content: string
}

const TAG_LINE_RE = /^\s*\[(.+?)\]\s*$/

/**
 * LCS-based line diff between before and after lyrics.
 */
export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.replace(/\r\n/g, '\n').split('\n')
  const b = afterText.replace(/\r\n/g, '\n').split('\n')
  const m = a.length
  const n = b.length

  // Guard against extreme sizes with a simple linear fallback.
  if (m * n > 250_000) {
    const out: DiffLine[] = []
    const maxLen = Math.max(m, n)
    for (let i = 0; i < maxLen; i++) {
      const hasA = i < m
      const hasB = i < n
      if (hasA && hasB && a[i] === b[i]) {
        out.push({ kind: 'same', text: a[i], beforeLine: i + 1, afterLine: i + 1 })
      } else {
        if (hasA) out.push({ kind: 'removed', text: a[i], beforeLine: i + 1 })
        if (hasB) out.push({ kind: 'added', text: b[i], afterLine: i + 1 })
      }
    }
    return out
  }

  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1]
      }
    }
  }

  const diff: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      diff.push({ kind: 'same', text: a[i], beforeLine: i + 1, afterLine: j + 1 })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ kind: 'removed', text: a[i], beforeLine: i + 1 })
      i++
    } else {
      diff.push({ kind: 'added', text: b[j], afterLine: j + 1 })
      j++
    }
  }
  while (i < m) {
    diff.push({ kind: 'removed', text: a[i], beforeLine: i + 1 })
    i++
  }
  while (j < n) {
    diff.push({ kind: 'added', text: b[j], afterLine: j + 1 })
    j++
  }
  return diff
}

export function formatUnifiedDiff(
  diff: readonly DiffLine[],
  beforeLabel = 'before',
  afterLabel = 'after',
): string {
  const lines = [`--- ${beforeLabel}`, `+++ ${afterLabel}`]
  for (const row of diff) {
    const prefix = row.kind === 'added' ? '+' : row.kind === 'removed' ? '-' : ' '
    lines.push(`${prefix} ${row.text}`)
  }
  return lines.join('\n')
}

export function parseSections(lyrics: string): LyricSectionBlock[] {
  const lines = lyrics.replace(/\r\n/g, '\n').split('\n')
  const sections: LyricSectionBlock[] = []
  let currentTag = ''
  let buffer: string[] = []

  const flush = (): void => {
    if (currentTag.length === 0 && buffer.join('').trim().length === 0) {
      buffer = []
      return
    }
    sections.push({
      tag: currentTag || '(Header)',
      content: buffer.join('\n').trimEnd(),
    })
    buffer = []
  }

  for (const line of lines) {
    if (TAG_LINE_RE.test(line)) {
      flush()
      currentTag = line.trim()
      continue
    }
    buffer.push(line)
  }
  flush()
  return sections
}

/**
 * Extracts unique structure section tags from lyrics (e.g., "[Verse 1]", "[Chorus]").
 */
export function extractSectionTags(lyrics: string): string[] {
  const tags: string[] = []
  const seen = new Set<string>()
  for (const line of lyrics.split('\n')) {
    const trimmed = line.trim()
    if (TAG_LINE_RE.test(trimmed)) {
      const key = trimmed.toLowerCase()
      if (!seen.has(key)) {
        seen.add(key)
        tags.push(trimmed)
      }
    }
  }
  return tags
}

/**
 * Reverts a single tagged section in `currentLyrics` back to its content from `beforeLyrics`.
 * Matches tag case-insensitively. If the section exists in `beforeLyrics` but not `currentLyrics`,
 * appends it at the end.
 */
export function revertSection(
  currentLyrics: string,
  beforeLyrics: string,
  sectionTag: string,
): string {
  const targetKey = sectionTag.trim().toLowerCase()
  const beforeSections = parseSections(beforeLyrics)
  const beforeMatch = beforeSections.find((s) => s.tag.trim().toLowerCase() === targetKey)
  if (!beforeMatch) return currentLyrics

  const currentSections = parseSections(currentLyrics)
  let replaced = false
  const nextSections = currentSections.map((sec) => {
    if (!replaced && sec.tag.trim().toLowerCase() === targetKey) {
      replaced = true
      return { tag: sec.tag, content: beforeMatch.content }
    }
    return sec
  })

  if (!replaced) {
    nextSections.push({ tag: beforeMatch.tag, content: beforeMatch.content })
  }

  return nextSections
    .map((sec) => {
      if (sec.tag === '(Header)') return sec.content
      return sec.content.trim().length > 0 ? `${sec.tag}\n${sec.content}` : sec.tag
    })
    .join('\n\n')
    .trim()
}
