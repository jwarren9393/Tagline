import type { EvalCheck, EvalSummary, GenerationResult } from '@/types/tagline'
import { ClicheDetector } from '@/services/clicheDetector'
import { SyllableAnalyzer } from '@/services/syllableAnalyzer'

export interface PromptEvalInput {
  lyrics: string
  style: string
  exclude?: string
}

/**
 * Deterministic quality harness for Suno-ready lyrics + style.
 *
 * Used after generation, in the results UI, and in unit tests with fixtures
 * so prompt changes can be scored without burning Suno credits.
 */
export class PromptEval {
  evaluate({ lyrics, style, exclude = '' }: PromptEvalInput): EvalSummary {
    const checks: EvalCheck[] = [
      this._hasStructureTags(lyrics),
      this._chorusPresent(lyrics),
      this._chorusRepeats(lyrics),
      this._tagsOnOwnLines(lyrics),
      this._noStoryInStyle(style),
      this._noNegativesInStyle(style),
      this._styleFrontLoadsGenre(style),
      this._styleHasBpmOrTempoCue(style),
      this._underCharBudgets(lyrics, style, exclude),
      this._clicheDensity(lyrics),
      this._syllableConsistency(lyrics),
      this._conversationalLineLength(lyrics),
      this._verseRhymePresence(lyrics),
    ]

    const maxScore = checks.reduce((s, c) => s + c.weight, 0)
    const score = checks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0)

    return {
      score,
      maxScore,
      checks,
      ranAt: new Date().toISOString(),
    }
  }

  evaluateResult(result: GenerationResult): EvalSummary {
    return this.evaluate({
      lyrics: result.lyrics,
      style: result.stylePrompt,
      exclude: result.excludeStyles,
    })
  }

  private _hasStructureTags(lyrics: string): EvalCheck {
    const tags = lyrics.match(/^\s*\[.+\]\s*$/gm) ?? []
    const ok = tags.length >= 3
    return {
      id: 'structure_tags',
      label: 'Has multiple Suno structure tags',
      passed: ok,
      weight: 3,
      detail: ok ? `${tags.length} tags` : 'Need at least 3 section tags',
    }
  }

  private _chorusPresent(lyrics: string): EvalCheck {
    const ok = /^\s*\[Chorus/im.test(lyrics)
    return {
      id: 'chorus_present',
      label: 'Includes a [Chorus]',
      passed: ok,
      weight: 2,
      detail: ok ? 'Found' : 'Missing [Chorus]',
    }
  }

  private _chorusRepeats(lyrics: string): EvalCheck {
    const bodies = this._sectionBodies(lyrics, 'chorus')
    if (bodies.length < 2) {
      return {
        id: 'chorus_repeat',
        label: 'Chorus repeats verbatim',
        passed: true,
        weight: 2,
        detail: 'Only one chorus (skipped)',
      }
    }
    // Compare sung lines only — parenthetical ad-libs may vary by chorus.
    const first = this._normalizeSungSection(bodies[0])
    const allSame = bodies.every((b) => this._normalizeSungSection(b) === first)
    return {
      id: 'chorus_repeat',
      label: 'Chorus repeats verbatim',
      passed: allSame,
      weight: 2,
      detail: allSame
        ? `${bodies.length} matching choruses (ad-libs ignored)`
        : 'Sung chorus text differs between appearances',
    }
  }

  private _tagsOnOwnLines(lyrics: string): EvalCheck {
    const bad = /\[[^\]]+\]\S/.test(lyrics) || /\S\[[^\]]+\]/.test(lyrics)
    let shared = false
    for (const line of lyrics.split('\n')) {
      const t = line.trim()
      if (t.includes('[') && t.includes(']') && !/^\[.+\]$/.test(t)) {
        if (!/^\[.+:.+\]$/.test(t)) {
          shared = true
          break
        }
      }
    }
    const ok = !bad && !shared
    return {
      id: 'tags_own_lines',
      label: 'Structure tags on their own lines',
      passed: ok,
      weight: 2,
      detail: ok ? 'OK' : 'Tag appears inline with lyric text',
    }
  }

  private _noStoryInStyle(style: string): EvalCheck {
    const lower = style.toLowerCase()
    const storyHits: string[] = []
    // Do NOT flag bare "verse"/"chorus" — Style often says "choir on chorus".
    for (const term of [
      'about a ',
      'tells the story',
      'tell the story',
      'lyrics about',
      'song about',
      '[intro]',
      '[verse',
      '[chorus',
      '[bridge',
    ]) {
      if (lower.includes(term)) storyHits.push(term.trim())
    }
    if (/\bverse\s+and\s+chorus\b/.test(lower)) {
      storyHits.push('verse and chorus')
    }
    const ok = storyHits.length === 0
    return {
      id: 'style_no_story',
      label: 'Style has no story / section tags',
      passed: ok,
      weight: 3,
      detail: ok ? 'OK' : `Found: ${storyHits.join(', ')}`,
    }
  }

  private _noNegativesInStyle(style: string): EvalCheck {
    const lower = style.toLowerCase()
    const hit =
      /\bno\s+[a-z]/.test(lower) ||
      lower.includes('without ') ||
      lower.includes('avoid ') ||
      lower.includes("don't ")
    return {
      id: 'style_no_negatives',
      label: 'Negatives not inline in Style',
      passed: !hit,
      weight: 2,
      detail: hit ? 'Move negatives to Exclude Styles' : 'OK',
    }
  }

  private _styleFrontLoadsGenre(style: string): EvalCheck {
    const first = style.trim().split(/[,.]/)[0]?.toLowerCase() ?? ''
    const genreish =
      /\b(pop|rock|folk|country|hip-?hop|rap|r&b|soul|metal|jazz|blues|electronic|synth|indie|ballad|punk|latin|reggaeton|edm|trap|ambient)\b/.test(
        first,
      )
    return {
      id: 'style_genre_first',
      label: 'Style front-loads genre/subgenre',
      passed: genreish,
      weight: 2,
      detail: genreish ? `“${first.trim()}”` : 'Lead with genre, not mood/story',
    }
  }

  private _styleHasBpmOrTempoCue(style: string): EvalCheck {
    const ok =
      /\b\d{2,3}\s*bpm\b/i.test(style) ||
      /\b(slow|midtempo|mid-tempo|uptempo|up-tempo|ballad tempo)\b/i.test(style)
    return {
      id: 'style_tempo',
      label: 'Style includes BPM or tempo cue',
      passed: ok,
      weight: 1,
      detail: ok ? 'OK' : 'Add BPM or tempo descriptor',
    }
  }

  private _underCharBudgets(lyrics: string, style: string, exclude: string): EvalCheck {
    const ok = lyrics.length <= 4500 && style.length <= 1000 && exclude.length <= 1000
    return {
      id: 'char_budgets',
      label: 'Under Suno character sweet spots',
      passed: ok,
      weight: 1,
      detail: `lyrics ${lyrics.length}/4500 · style ${style.length}/1000 · exclude ${exclude.length}/1000`,
    }
  }

  private _clicheDensity(lyrics: string): EvalCheck {
    const hits = ClicheDetector.scan(lyrics)
    const lines = lyrics
      .split('\n')
      .filter((l) => l.trim().length > 0 && !l.trim().startsWith('[')).length
    const density = lines === 0 ? 0 : hits.length / lines
    const ok = hits.length <= 2 && density <= 0.25
    return {
      id: 'cliche_density',
      label: 'Low cliché density',
      passed: ok,
      weight: 3,
      detail:
        hits.length === 0
          ? 'No known cliché hits'
          : `${hits.length} hit(s): ${hits
              .slice(0, 3)
              .map((h) => h.term)
              .join(', ')}`,
    }
  }

  private _syllableConsistency(lyrics: string): EvalCheck {
    const feedback = SyllableAnalyzer.analyze(lyrics)
    const badSections = feedback.sectionSummaries.filter((s) => s.isInconsistent).length
    const longLines = feedback.syllableNotes.filter((n) => n.includes('may rush')).length
    const ok = badSections === 0 && longLines <= 1
    return {
      id: 'syllable_consistency',
      label: 'Syllable consistency within sections',
      passed: ok,
      weight: 2,
      detail: ok
        ? 'OK'
        : `${badSections} inconsistent section(s), ${longLines} very long line(s)`,
    }
  }

  private _conversationalLineLength(lyrics: string): EvalCheck {
    const lyricLines = lyrics.split('\n').filter((l) => {
      const t = l.trim()
      return t.length > 0 && !t.startsWith('[')
    })
    let long = 0
    for (const line of lyricLines) {
      const cleaned = line.replace(/\([^)]*\)/g, '').trim()
      if (cleaned.split(/\s+/).filter(Boolean).length > 14) long++
    }
    const ok = long <= 2
    return {
      id: 'line_length',
      label: 'Lines stay singably short',
      passed: ok,
      weight: 2,
      detail: ok ? 'OK' : `${long} overly wordy line(s)`,
    }
  }

  /**
   * Orthographic end-rhyme heuristic on verse sections (AABB or ABAB).
   */
  private _verseRhymePresence(lyrics: string): EvalCheck {
    const verses = [
      ...this._sectionBodies(lyrics, 'verse'),
      ...this._sectionBodies(lyrics, 'pre-chorus'),
      ...this._sectionBodies(lyrics, 'prechorus'),
    ]
    if (verses.length === 0) {
      return {
        id: 'verse_rhyme',
        label: 'Verses show end rhyme',
        passed: true,
        weight: 2,
        detail: 'No verse sections (skipped)',
      }
    }

    let pairs = 0
    let hits = 0
    for (const body of verses) {
      const ends = body
        .split('\n')
        .map((l) => this._lineEndWord(l))
        .filter((w) => w.length > 0)
      if (ends.length < 2) continue

      let aabbPairs = 0
      let aabbHits = 0
      for (let i = 0; i + 1 < ends.length; i += 2) {
        aabbPairs++
        if (this._endsRhyme(ends[i], ends[i + 1])) aabbHits++
      }

      let ababPairs = 0
      let ababHits = 0
      for (let i = 0; i + 3 < ends.length; i += 4) {
        ababPairs += 2
        if (this._endsRhyme(ends[i], ends[i + 2])) ababHits++
        if (this._endsRhyme(ends[i + 1], ends[i + 3])) ababHits++
      }

      const aabbRate = aabbPairs === 0 ? 0 : aabbHits / aabbPairs
      const ababRate = ababPairs === 0 ? 0 : ababHits / ababPairs
      if (ababPairs > 0 && ababRate > aabbRate) {
        pairs += ababPairs
        hits += ababHits
      } else {
        pairs += aabbPairs
        hits += aabbHits
      }
    }

    const rate = pairs === 0 ? 1 : hits / pairs
    const ok = rate >= 0.45
    return {
      id: 'verse_rhyme',
      label: 'Verses show end rhyme',
      passed: ok,
      weight: 2,
      detail:
        pairs === 0
          ? 'Insufficient lines'
          : `${Math.round(rate * 100)}% rhyming pairs (${hits}/${pairs})`,
    }
  }

  private _sectionBodies(lyrics: string, sectionName: string): string[] {
    const lines = lyrics.split('\n')
    const bodies: string[] = []
    const tagRe = /^\s*\[(.+?)\]\s*$/
    let buf: string[] | null = null
    let capture = false

    const flush = (): void => {
      if (capture && buf !== null) {
        bodies.push(buf.join('\n').trim())
      }
      buf = null
      capture = false
    }

    for (const line of lines) {
      const m = tagRe.exec(line)
      if (m !== null) {
        flush()
        const name = m[1].toLowerCase()
        capture = name.startsWith(sectionName.toLowerCase())
        if (capture) buf = []
        continue
      }
      if (capture && buf !== null) {
        buf.push(line)
      }
    }
    flush()
    return bodies
  }

  /** Sung chorus only: drop parentheticals and ad-lib-only lines. */
  private _normalizeSungSection(body: string): string {
    return body
      .split('\n')
      .map((l) => l.replace(/\([^)]*\)/g, '').trim())
      .filter((l) => l.length > 0)
      .join('\n')
      .toLowerCase()
  }

  private _lineEndWord(line: string): string {
    let cleaned = line.replace(/\([^)]*\)/g, ' ').trim()
    if (cleaned.length === 0 || cleaned.startsWith('[')) return ''
    cleaned = cleaned.replace(/[^A-Za-z0-9\s-]/g, '')
    const parts = cleaned.split(/\s+/).filter((p) => p.length > 0)
    if (parts.length === 0) return ''
    return parts[parts.length - 1].toLowerCase()
  }

  private _endsRhyme(a: string, b: string): boolean {
    if (a.length === 0 || b.length === 0) return false
    if (a === b) return true
    const ea = this._rhymeKey(a)
    const eb = this._rhymeKey(b)
    if (ea.length === 0 || eb.length === 0) return false
    if (ea === eb) return true
    // Soft orthographic near-rhyme: last 2 chars of raw ending match.
    if (ea.length >= 2 && eb.length >= 2 && ea.slice(-2) === eb.slice(-2)) {
      return true
    }
    return false
  }

  /** Rough rhyme key: last-vowel ending folded into common spelling families. */
  private _rhymeKey(word: string): string {
    let w = word.toLowerCase().replace(/[^a-z]/g, '')
    if (w.length === 0) return ''
    // Only strip plural/past when the stem stays long enough.
    for (const suf of ['ed', 'er', 'est', 'ly', 's']) {
      if (w.length > suf.length + 3 && w.endsWith(suf)) {
        w = w.slice(0, w.length - suf.length)
        break
      }
    }
    // Prefer last 3 letters — more stable than pure vowel-coda for "there"/"chair".
    const ending = w.length <= 3 ? w : w.slice(-3)
    return this._foldRhymeFamily(ending)
  }

  private _foldRhymeFamily(ending: string): string {
    const families: readonly (readonly string[])[] = [
      ['air', 'are', 'ear', 'ere', 'eir'],
      ['ight', 'ite', 'yte'],
      ['oor', 'ore', 'our', 'aure'],
      ['ame', 'aim'],
      ['ine', 'ign', 'yme'],
      ['all', 'awl', 'aul'],
      ['ay', 'ey', 'eigh'],
      ['oh', 'ow', 'oe', 'o'],
      ['ome', 'oam', 'own', 'one'], // home / alone / own — allow slant
      ['oo', 'ue', 'ew', 'u'],
      ['ack', 'ak'],
      ['ick', 'ick'],
      ['ing', 'in'],
    ]
    for (const family of families) {
      for (const form of family) {
        if (ending === form || ending.endsWith(form)) return family[0]
      }
    }
    return ending
  }
}

export const promptEval = new PromptEval()
