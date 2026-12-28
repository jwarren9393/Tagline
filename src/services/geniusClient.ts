import { TrackMatch } from '@/services/trackMatch'

export interface GeniusSongHint {
  readonly title: string
  readonly fullTitle: string
  readonly artistName: string
  readonly url: string
  /**
   * Ephemeral lyrics for in-memory pattern analysis ONLY.
   * NEVER persist to SongIdea, GenerationSession, history, or Style/Lyrics outputs.
   */
  readonly lyrics: string
  readonly skipped?: boolean
  readonly skipReason?: string
}

export const EMPTY_GENIUS_HINT: GeniusSongHint = {
  title: '',
  fullTitle: '',
  artistName: '',
  url: '',
  lyrics: '',
}

export function isGeniusHintEmpty(hint: GeniusSongHint): boolean {
  return hint.title.length === 0 && hint.url.length === 0 && hint.lyrics.length === 0
}

export function geniusHintHasLyrics(hint: GeniusSongHint): boolean {
  return hint.lyrics.trim().length > 0
}

export function formatGeniusBrief(hint: GeniusSongHint): string {
  const parts: string[] = []
  if (hint.fullTitle) {
    parts.push(hint.fullTitle)
  } else if (hint.title) {
    parts.push(hint.title)
  }
  if (hint.artistName) parts.push(`artist: ${hint.artistName}`)
  if (hint.url) parts.push(hint.url)
  if (geniusHintHasLyrics(hint)) {
    parts.push(`lyrics_chars: ${hint.lyrics.trim().length}`)
  }
  return parts.join(' · ')
}

/**
 * Remove Genius chrome / related-song promo text from ephemeral lyrics snippets.
 */
export function scrubGeniusLyrics(raw: string): string {
  let s = raw
  s = s.replace(/^\d+\s+Contributors.*$/gm, '')
  s = s.replace(/You might also like[\s\S]*/i, (match) => {
    const nextTag = /\n\s*\[/.exec(match)
    if (!nextTag) return ''
    return match.slice(nextTag.index)
  })
  s = s.replace(/^Embed\s*$/gm, '')
  s = s.replace(/\n{3,}/g, '\n\n')
  return s.trim()
}

/**
 * Browser client for Genius lookup via the Worker proxy (`/api/dna/genius`).
 * Gracefully handles `{ skipped: true }` when `GENIUS_API_TOKEN` is unset.
 *
 * Strictly enforces TrackMatch: miss > wrong song.
 */
export class GeniusClient {
  private readonly fetchImpl: typeof fetch

  constructor(options: { fetchImpl?: typeof fetch } = {}) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  }

  async lookupSong(params: { artist: string; song: string }): Promise<GeniusSongHint> {
    const a = params.artist.trim()
    const s = params.song.trim()
    const query = [a, s].filter(Boolean).join(' ').trim()
    if (!query) return EMPTY_GENIUS_HINT

    const searchParams = new URLSearchParams({ q: query })
    const res = await this.fetchImpl(`/api/dna/genius?${searchParams.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return EMPTY_GENIUS_HINT

    let decoded: unknown
    try {
      decoded = await res.json()
    } catch {
      return EMPTY_GENIUS_HINT
    }
    if (typeof decoded !== 'object' || decoded === null) return EMPTY_GENIUS_HINT
    const record = decoded as Record<string, unknown>

    if (record.skipped === true) {
      return {
        ...EMPTY_GENIUS_HINT,
        skipped: true,
        skipReason:
          typeof record.reason === 'string'
            ? record.reason
            : 'Genius lookup skipped',
      }
    }

    const response = record.response
    if (typeof response !== 'object' || response === null) return EMPTY_GENIUS_HINT
    const hits = (response as Record<string, unknown>).hits
    if (!Array.isArray(hits) || hits.length === 0) return EMPTY_GENIUS_HINT

    let best: Record<string, unknown> | null = null
    let bestScore = 0
    for (const rawHit of hits) {
      if (typeof rawHit !== 'object' || rawHit === null) continue
      const hit = rawHit as Record<string, unknown>
      if (String(hit.type ?? '') !== 'song') continue
      const result = hit.result
      if (typeof result !== 'object' || result === null) continue
      const map = result as Record<string, unknown>
      const score = this.matchScore(map, a, s)
      if (score > bestScore) {
        bestScore = score
        best = map
      }
    }
    if (!best || bestScore <= 0) return EMPTY_GENIUS_HINT

    const title = String(best.title ?? '').trim()
    const fullTitle = String(best.full_title ?? title).trim()
    const url = String(best.url ?? '').trim()
    const primary = best.primary_artist
    let artistName = a
    if (typeof primary === 'object' && primary !== null) {
      const n = String((primary as Record<string, unknown>).name ?? '').trim()
      if (n) artistName = n
    }

    // Optional ephemeral lyrics field only if provided; never persisted downstream.
    const rawLyrics =
      typeof best.lyrics === 'string'
        ? best.lyrics
        : typeof record.lyrics === 'string'
          ? record.lyrics
          : ''

    return {
      title,
      fullTitle,
      artistName,
      url,
      lyrics: rawLyrics ? scrubGeniusLyrics(rawLyrics) : '',
    }
  }

  private matchScore(result: Record<string, unknown>, artist: string, song: string): number {
    const title = String(result.title ?? '').trim()
    const fullTitle = String(result.full_title ?? title).trim()
    const primary = result.primary_artist
    const artistName =
      typeof primary === 'object' && primary !== null
        ? String((primary as Record<string, unknown>).name ?? '').trim()
        : ''
    const blob = `${artistName} ${title} ${fullTitle}`
    if (TrackMatch.isJunkCover(blob)) return 0

    if (song) {
      const titleOk =
        TrackMatch.titleMatches(title, song) || TrackMatch.titleMatches(fullTitle, song)
      if (!titleOk) return 0
    }
    if (artist && artistName && !TrackMatch.artistMatches(artistName, artist)) {
      return 0
    }

    let score = song ? 10 : 3
    if (song && TrackMatch.norm(title) === TrackMatch.norm(song)) score += 5
    if (artist && TrackMatch.norm(artistName) === TrackMatch.norm(artist)) score += 5
    return score
  }
}
