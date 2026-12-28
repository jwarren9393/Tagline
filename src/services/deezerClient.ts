import { TrackMatch } from '@/services/trackMatch'

export interface DeezerTrackHint {
  readonly id: string
  readonly title: string
  readonly artistName: string
  readonly albumTitle: string
  readonly bpm: number | null
  readonly durationSec: number | null
  readonly gainDb: number | null
  readonly rank: number | null
  readonly link: string
}

export const EMPTY_DEEZER_HINT: DeezerTrackHint = {
  id: '',
  title: '',
  artistName: '',
  albumTitle: '',
  bpm: null,
  durationSec: null,
  gainDb: null,
  rank: null,
  link: '',
}

export function isDeezerHintEmpty(hint: DeezerTrackHint): boolean {
  return hint.title.length === 0 && hint.id.length === 0
}

export function deezerHintHasBpm(hint: DeezerTrackHint): boolean {
  return typeof hint.bpm === 'number' && Number.isFinite(hint.bpm) && hint.bpm > 0
}

export function formatDeezerBrief(hint: DeezerTrackHint): string {
  const parts: string[] = []
  if (hint.artistName && hint.title) {
    parts.push(`${hint.artistName} - ${hint.title}`)
  } else if (hint.title) {
    parts.push(hint.title)
  }
  if (deezerHintHasBpm(hint)) {
    const bpm = hint.bpm!
    parts.push(`bpm: ${bpm % 1 === 0 ? bpm.toFixed(0) : bpm.toFixed(1)}`)
  }
  if (hint.durationSec !== null && hint.durationSec > 0) {
    parts.push(`duration_sec: ${hint.durationSec}`)
  }
  if (hint.gainDb !== null && Number.isFinite(hint.gainDb)) {
    parts.push(`gain_db: ${hint.gainDb.toFixed(2)}`)
  }
  if (hint.albumTitle) parts.push(`album: ${hint.albumTitle}`)
  return parts.join(' · ')
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function asInt(value: unknown): number | null {
  const n = asNumber(value)
  return n === null ? null : Math.round(n)
}

function readArtistName(track: Record<string, unknown>): string {
  const artist = track.artist
  if (typeof artist === 'object' && artist !== null) {
    return String((artist as Record<string, unknown>).name ?? '').trim()
  }
  return ''
}

function readAlbumTitle(track: Record<string, unknown>): string {
  const album = track.album
  if (typeof album === 'object' && album !== null) {
    return String((album as Record<string, unknown>).title ?? '').trim()
  }
  return ''
}

/**
 * Browser client for Deezer catalog audio enrichment (BPM, duration, gain)
 * via the Worker proxy (`/api/dna/deezer`).
 *
 * Strictly enforces TrackMatch: miss > wrong song. Artist-only neighbors are
 * never attached.
 */
export class DeezerClient {
  private readonly fetchImpl: typeof fetch

  constructor(options: { fetchImpl?: typeof fetch } = {}) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  }

  async lookupTrack(params: { artist: string; song: string }): Promise<DeezerTrackHint> {
    const a = params.artist.trim()
    const s = params.song.trim()
    if (!a && !s) return EMPTY_DEEZER_HINT
    // Song title is required for audio attachment — without it we would only
    // guess among an artist's catalog.
    if (!s) return EMPTY_DEEZER_HINT

    const query = [a, s].filter(Boolean).join(' ')
    const searchParams = new URLSearchParams({ q: query, limit: '12' })
    const res = await this.fetchImpl(`/api/dna/deezer?${searchParams.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return EMPTY_DEEZER_HINT

    let decoded: unknown
    try {
      decoded = await res.json()
    } catch {
      return EMPTY_DEEZER_HINT
    }
    if (typeof decoded !== 'object' || decoded === null) return EMPTY_DEEZER_HINT
    const data = (decoded as Record<string, unknown>).data
    if (!Array.isArray(data) || data.length === 0) return EMPTY_DEEZER_HINT

    const ranked: Array<{ track: Record<string, unknown>; score: number }> = []
    for (const item of data) {
      if (typeof item !== 'object' || item === null) continue
      const map = item as Record<string, unknown>
      const score = this.matchScore(map, a, s)
      if (score <= 0) continue
      ranked.push({ track: map, score })
    }
    if (ranked.length === 0) return EMPTY_DEEZER_HINT
    ranked.sort((x, y) => y.score - x.score)

    // Prefer a title-matched hit that also has BPM; never leave the match set.
    let chosen: Record<string, unknown> | null = null
    for (const cand of ranked.slice(0, 5)) {
      const id = cand.track.id
      if (id === undefined || id === null) continue
      const full = await this.fetchTrack(String(id))
      const map = full ?? cand.track
      const title = String(map.title ?? '').trim()
      if (!TrackMatch.titleMatches(title, s)) continue
      const artistName = readArtistName(map)
      if (a && artistName && !TrackMatch.artistMatches(artistName, a)) continue
      chosen = map
      const bpm = asNumber(map.bpm)
      if (bpm !== null && bpm > 0) break
    }
    if (!chosen) return EMPTY_DEEZER_HINT

    return {
      id: String(chosen.id ?? '').trim(),
      title: String(chosen.title ?? '').trim(),
      artistName: readArtistName(chosen),
      albumTitle: readAlbumTitle(chosen),
      bpm: asNumber(chosen.bpm),
      durationSec: asInt(chosen.duration),
      gainDb: asNumber(chosen.gain),
      rank: asInt(chosen.rank),
      link: String(chosen.link ?? '').trim(),
    }
  }

  private async fetchTrack(id: string): Promise<Record<string, unknown> | null> {
    if (!/^\d+$/.test(id.trim())) return null
    const params = new URLSearchParams({ id: id.trim() })
    const res = await this.fetchImpl(`/api/dna/deezer?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    try {
      const decoded = (await res.json()) as unknown
      if (typeof decoded === 'object' && decoded !== null && !Array.isArray(decoded)) {
        return decoded as Record<string, unknown>
      }
      return null
    } catch {
      return null
    }
  }

  private matchScore(track: Record<string, unknown>, artist: string, song: string): number {
    const title = String(track.title ?? '').trim()
    const artistName = readArtistName(track)
    const blob = `${artistName} ${title}`
    if (TrackMatch.isJunkCover(blob)) return 0
    if (!TrackMatch.titleMatches(title, song)) return 0
    if (artist && !TrackMatch.artistMatches(artistName, artist)) return 0

    let score = 10 // title matched
    if (artist && TrackMatch.norm(artistName) === TrackMatch.norm(artist)) score += 5
    if (TrackMatch.norm(title) === TrackMatch.norm(song)) score += 5
    return score
  }
}
