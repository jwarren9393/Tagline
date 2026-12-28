export interface TextEditValue {
  readonly text: string
  readonly selectionStart: number
  readonly selectionEnd: number
}

export interface WordRange {
  readonly word: string
  readonly start: number
  readonly end: number
}

/** Standard Suno structure tags + ad-lib helper for the one-tap tag bar. */
export const SUNO_QUICK_TAGS: readonly string[] = [
  '[Intro]',
  '[Verse 1]',
  '[Verse 2]',
  '[Pre-Chorus]',
  '[Chorus]',
  '[Bridge]',
  '[Outro]',
  '[Instrumental Break]',
  '()',
]

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

/**
 * Inserts a Suno structure tag (or `()` ad-lib) cleanly with proper spacing
 * and returns the updated text and cursor position ready for typing.
 */
export function insertStructureTag(value: TextEditValue, tag: string): TextEditValue {
  const { text } = value
  const start = clamp(value.selectionStart, 0, text.length)
  const end = clamp(Math.max(start, value.selectionEnd), 0, text.length)

  const before = text.slice(0, start)
  const after = text.slice(end)

  if (tag === '()') {
    const selected = start < end ? text.slice(start, end) : ''
    const prefixSpace =
      before.length > 0 && !before.endsWith(' ') && !before.endsWith('\n') ? ' ' : ''
    const inserted = `${prefixSpace}(${selected})`
    const newText = `${before}${inserted}${after}`
    const cursor =
      selected.length === 0
        ? before.length + prefixSpace.length + 1
        : before.length + inserted.length
    return {
      text: newText,
      selectionStart: cursor,
      selectionEnd: cursor,
    }
  }

  let leading = ''
  if (before.length > 0) {
    if (before.endsWith('\n\n')) {
      leading = ''
    } else if (before.endsWith('\n')) {
      leading = '\n'
    } else {
      leading = '\n\n'
    }
  }

  const trailing = after.startsWith('\n') ? '' : '\n'
  const inserted = `${leading}${tag}${trailing}`
  const newText = `${before}${inserted}${after}`
  const cursor = clamp(before.length + leading.length + tag.length + 1, 0, newText.length)

  return {
    text: newText,
    selectionStart: cursor,
    selectionEnd: cursor,
  }
}

/**
 * Extracts the word under the cursor or selection, along with its `[start, end)`
 * range in `text`. Returns `null` if no word character is found.
 */
export function extractWordAtSelection(
  text: string,
  selectionStart: number,
  selectionEnd = selectionStart,
): WordRange | null {
  if (!text) return null
  const startSel = clamp(selectionStart, 0, text.length)
  const endSel = clamp(Math.max(startSel, selectionEnd), 0, text.length)
  const wordChar = /[a-zA-Z']/

  if (startSel !== endSel) {
    const raw = text.slice(startSel, endSel).trim()
    const cleaned = raw.replace(/^[^a-zA-Z']+|[^a-zA-Z']+$/g, '')
    if (!cleaned) return null
    const idx = text.indexOf(cleaned, startSel)
    if (idx < 0) return null
    return { word: cleaned, start: idx, end: idx + cleaned.length }
  }

  let pos = startSel
  if (pos === text.length && pos > 0) pos--
  if (!wordChar.test(text[pos])) {
    if (pos > 0 && wordChar.test(text[pos - 1])) {
      pos--
    } else {
      return null
    }
  }

  let start = pos
  while (start > 0 && wordChar.test(text[start - 1])) {
    start--
  }
  let end = pos + 1
  while (end < text.length && wordChar.test(text[end])) {
    end++
  }

  const word = text.slice(start, end)
  return word ? { word, start, end } : null
}

/**
 * Replaces `[start, end)` in `value` with `replacement` and places the cursor after.
 */
export function replaceWordRange(
  value: TextEditValue,
  start: number,
  end: number,
  replacement: string,
): TextEditValue {
  const { text } = value
  const safeStart = clamp(start, 0, text.length)
  const safeEnd = clamp(end, safeStart, text.length)
  const newText = text.slice(0, safeStart) + replacement + text.slice(safeEnd)
  const cursor = safeStart + replacement.length
  return {
    text: newText,
    selectionStart: cursor,
    selectionEnd: cursor,
  }
}

/**
 * Appends a line/hook to the boneyard scratchpad separated cleanly by a newline.
 */
export function appendToBoneyard(current: string, line: string): string {
  const trimmedLine = line.trim()
  if (!trimmedLine) return current
  const trimmedCurrent = current.trimEnd()
  return trimmedCurrent ? `${trimmedCurrent}\n${trimmedLine}` : trimmedLine
}
