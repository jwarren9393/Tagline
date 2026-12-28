export interface MusicBrainzArtistHint {
  readonly name: string
  readonly type: string
  readonly country: string
  readonly tags: readonly string[]
}

export const EMPTY_MUSICBRAINZ_HINT: MusicBrainzArtistHint = {
  name: '',
  type: '',
  country: '',
  tags: [],
}

export function isMusicBrainzHintEmpty(hint: MusicBrainzArtistHint): boolean {
  return hint.name.length === 0 && hint.tags.length === 0
}

export function formatMusicBrainzBrief(hint: MusicBrainzArtistHint): string {
  const parts: string[] = []
  if (hint.name) parts.push(hint.name)
  if (hint.type) parts.push(hint.type)
  if (hint.country) parts.push(hint.country)
  if (hint.tags.length > 0) parts.push(`tags: ${hint.tags.join(', ')}`)
  return parts.join(' · ')
}

/**
 * Browser client for public MusicBrainz artist tags via the Worker proxy
 * (`/api/dna/musicbrainz`). Does NOT fetch lyrics.
 */
export class MusicBrainzClient {
  private readonly fetchImpl: typeof fetch

  constructor(options: { fetchImpl?: typeof fetch } = {}) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  }

  async lookupArtist(artistQuery: string): Promise<MusicBrainzArtistHint> {
    const q = artistQuery.trim()
    if (!q) return EMPTY_MUSICBRAINZ_HINT

    const params = new URLSearchParams({ artist: q })
    const res = await this.fetchImpl(`/api/dna/musicbrainz?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return EMPTY_MUSICBRAINZ_HINT

    let decoded: unknown
    try {
      decoded = await res.json()
    } catch {
      return EMPTY_MUSICBRAINZ_HINT
    }
    if (typeof decoded !== 'object' || decoded === null) return EMPTY_MUSICBRAINZ_HINT
    const artists = (decoded as Record<string, unknown>).artists
    if (!Array.isArray(artists) || artists.length === 0) return EMPTY_MUSICBRAINZ_HINT

    const first = artists[0]
    if (typeof first !== 'object' || first === null) return EMPTY_MUSICBRAINZ_HINT
    const map = first as Record<string, unknown>

    const name = String(map.name ?? q).trim()
    // Reject clearly wrong artists (first Lucene hit can be a near-miss).
    const nq = q.toLowerCase()
    const nn = name.toLowerCase()
    if (nn !== nq && !nn.includes(nq) && !nq.includes(nn)) {
      return EMPTY_MUSICBRAINZ_HINT
    }

    const tags: string[] = []
    if (Array.isArray(map.tags)) {
      const scored: Array<{ name: string; count: number }> = []
      for (const raw of map.tags) {
        if (typeof raw !== 'object' || raw === null) continue
        const t = raw as Record<string, unknown>
        const tagName = String(t.name ?? '').trim()
        const count =
          typeof t.count === 'number'
            ? t.count
            : Number.parseInt(String(t.count ?? '0'), 10) || 0
        if (tagName.length > 0) scored.push({ name: tagName, count })
      }
      scored.sort((a, b) => b.count - a.count)
      tags.push(...scored.slice(0, 8).map((e) => e.name))
    }

    return {
      name,
      type: String(map.type ?? '').trim(),
      country: String(map.country ?? '').trim(),
      tags,
    }
  }
}
