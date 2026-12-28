/// <reference types="node" />
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

function parseCssTokens(rawCss: string): Record<string, string> {
  const tokens: Record<string, string> = {}
  const re = /--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g
  let match: RegExpExecArray | null
  while ((match = re.exec(rawCss)) !== null) {
    tokens[match[1]] = match[2].toLowerCase()
  }
  return tokens
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const linear = [r, g, b].map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

describe('WCAG AA contrast for src/index.css studio theme tokens', () => {
  const css = readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8')
  const tokens = parseCssTokens(css)

  const pairs: Array<[string, string, string]> = [
    ['text on ink', 'text', 'ink'],
    ['text on ink-elevated', 'text', 'ink-elevated'],
    ['text on ink-soft', 'text', 'ink-soft'],
    ['text-muted on ink', 'text-muted', 'ink'],
    ['text-muted on ink-elevated', 'text-muted', 'ink-elevated'],
    ['ink on amber (primary button)', 'ink', 'amber'],
    ['amber on ink', 'amber', 'ink'],
    ['mint on ink', 'mint', 'ink'],
    ['mint on ink-elevated', 'mint', 'ink-elevated'],
    ['danger on ink', 'danger', 'ink'],
  ]

  for (const [label, fg, bg] of pairs) {
    it(`${label} meets WCAG AA (>= 4.5:1)`, () => {
      expect(tokens[fg]).toBeDefined()
      expect(tokens[bg]).toBeDefined()
      const ratio = contrastRatio(tokens[fg], tokens[bg])
      expect(ratio).toBeGreaterThanOrEqual(4.5)
    })
  }
})
