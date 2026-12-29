import { SystemPrompts } from '@/prompts/systemPrompts'
import {
  DeezerClient,
  EMPTY_DEEZER_HINT,
  deezerHintHasBpm,
  isDeezerHintEmpty,
  type DeezerTrackHint,
} from '@/services/deezerClient'
import {
  EMPTY_GENIUS_HINT,
  GeniusClient,
  formatGeniusBrief,
  geniusHintHasLyrics,
  isGeniusHintEmpty,
  type GeniusSongHint,
} from '@/services/geniusClient'
import {
  EMPTY_MUSICBRAINZ_HINT,
  MusicBrainzClient,
  formatMusicBrainzBrief,
  isMusicBrainzHintEmpty,
  type MusicBrainzArtistHint,
} from '@/services/musicbrainzClient'
import {
  NanoGptClient,
  PipelineCancellationToken,
  extractJsonObject,
  type TokenCallback,
} from '@/services/nanogptClient'
import type { AudioProfile, InspirationDna, InspirationDnaBorrow } from '@/types/tagline'

export const DEFAULT_DNA_BORROW: InspirationDnaBorrow = {
  vocals: true,
  soundGroove: true,
  tempoBpm: true,
  lyricCadence: true,
}

export function resolveDnaBorrow(dna: InspirationDna | null | undefined): InspirationDnaBorrow {
  return {
    vocals: dna?.borrow?.vocals ?? true,
    soundGroove: dna?.borrow?.soundGroove ?? true,
    tempoBpm: dna?.borrow?.tempoBpm ?? true,
    lyricCadence: dna?.borrow?.lyricCadence ?? true,
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildForbiddenNamePatterns(names: readonly string[]): RegExp[] {
  const out: RegExp[] = []
  for (const raw of names) {
    const clean = raw.trim()
    if (clean.length < 3) continue
    out.push(new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'i'))
    // Also catch distinctive multi-word artist/song tokens >= 4 chars when unambiguous?
    // Keep it tight to exact full name (case-insensitive) plus hyphen/apostrophe variants.
  }
  return out
}

const REFERENCE_PHRASE_PATTERNS: readonly RegExp[] = [
  /\bsounds?\s+like\b/i,
  /\bin\s+the\s+style\s+of\b/i,
  /\breminds?\s+me\s+of\b/i,
  /\btype\s+beat\b/i,
  /\bakin\s+to\b/i,
]

/**
 * Strips any tag containing the reference artist/song name or "sounds like X" phrasing.
 * Secondary safety net alongside the hard prompt guardrail.
 */
export function sanitizeNameFreeTags(
  tags: readonly string[],
  forbiddenNames: readonly string[] = [],
): string[] {
  const namePatterns = buildForbiddenNamePatterns(forbiddenNames)
  const seen = new Set<string>()
  const out: string[] = []

  for (const raw of tags) {
    const cleaned = raw
      .trim()
      .replace(/^(?:[-*•]|\d+[.)])\s*/, '')
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
      .trim()
    if (!cleaned) continue
    if (REFERENCE_PHRASE_PATTERNS.some((re) => re.test(cleaned))) continue
    if (namePatterns.some((re) => re.test(cleaned))) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(cleaned)
  }
  return out
}

/**
 * Removes reference artist/song names or "sounds like ..." clauses from comma-separated
 * or prose style hints so reference names never leak into Style prompts.
 */
export function stripReferenceNames(
  text: string,
  forbiddenNames: readonly string[] = [],
): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  const namePatterns = buildForbiddenNamePatterns(forbiddenNames)
  if (namePatterns.length === 0 && !REFERENCE_PHRASE_PATTERNS.some((re) => re.test(trimmed))) {
    return trimmed
  }
  const parts = trimmed
    .split(/,\s*/)
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false
      if (REFERENCE_PHRASE_PATTERNS.some((re) => re.test(part))) return false
      return !namePatterns.some((re) => re.test(part))
    })
  return parts.join(', ').trim()
}

export function getDnaVocalTags(dna: InspirationDna | null | undefined): string[] {
  if (!dna) return []
  const forbidden = [dna.artist, dna.songTitle].filter(Boolean)
  if (Array.isArray(dna.vocalTags) && dna.vocalTags.length > 0) {
    return sanitizeNameFreeTags(dna.vocalTags, forbidden)
  }
  const fallback = dna.vocalCharacter?.trim()
  if (!fallback) return []
  const split = fallback
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 42)
  return sanitizeNameFreeTags(split.length > 0 ? split : [fallback], forbidden).slice(0, 8)
}

export function getDnaSoundGrooveTags(dna: InspirationDna | null | undefined): string[] {
  if (!dna) return []
  const forbidden = [dna.artist, dna.songTitle].filter(Boolean)
  if (Array.isArray(dna.soundGrooveTags) && dna.soundGrooveTags.length > 0) {
    return sanitizeNameFreeTags(dna.soundGrooveTags, forbidden)
  }
  const combined = [...(dna.sonicPalette ?? []), ...(dna.musicBrainzTags ?? [])]
  return sanitizeNameFreeTags(combined, forbidden).slice(0, 8)
}

export function getDnaCadenceNotes(dna: InspirationDna | null | undefined): string[] {
  if (!dna) return []
  const forbidden = [dna.artist, dna.songTitle].filter(Boolean)
  if (Array.isArray(dna.cadenceNotes) && dna.cadenceNotes.length > 0) {
    return sanitizeNameFreeTags(dna.cadenceNotes, forbidden)
  }
  const hadExcerpt =
    Boolean(dna.pastedExcerpt?.trim()) ||
    Boolean(dna.sources?.includes('user_paste')) ||
    Boolean(dna.sources?.includes('genius'))
  if (!hadExcerpt) return []
  return sanitizeNameFreeTags(dna.lyricCraft ?? [], forbidden).slice(0, 4)
}

export function dnaHasLayerData(dna: InspirationDna | null | undefined): {
  vocals: boolean
  soundGroove: boolean
  tempoBpm: boolean
  lyricCadence: boolean
} {
  return {
    vocals: getDnaVocalTags(dna).length > 0 || Boolean(dna?.vocalCharacter?.trim()),
    soundGroove:
      getDnaSoundGrooveTags(dna).length > 0 ||
      Boolean(dna?.productionHints?.trim()) ||
      Boolean(dna?.styleSeedHints?.trim()),
    tempoBpm: getDetectedDnaBpm(dna) !== null,
    lyricCadence: getDnaCadenceNotes(dna).length > 0,
  }
}

/**
 * Builds a clean, strictly name-free Style seed from extracted vocal + sound/groove tags
 * suitable for saving directly to the Dexie Vibe Vault.
 */
export function buildDnaVibeSeed(dna: InspirationDna | null | undefined): string {
  if (!dna) return ''
  const forbidden = [dna.artist, dna.songTitle].filter(Boolean)
  const combined = sanitizeNameFreeTags(
    [...getDnaSoundGrooveTags(dna), ...getDnaVocalTags(dna)],
    forbidden,
  )
  if (combined.length > 0) return combined.join(', ')
  return stripReferenceNames(dna.styleSeedHints ?? '', forbidden)
}

export class InspirationDnaError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InspirationDnaError'
  }
}

export interface DnaEnrichmentResult {
  mbHint: MusicBrainzArtistHint
  geniusHint: GeniusSongHint
  deezerHint: DeezerTrackHint
  audioProfile: AudioProfile | null
  sources: string[]
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map((v) => String(v).trim()).filter((s) => s.length > 0)
}

/**
 * Deterministic fingerprint of user-facing Inspiration DNA sources ONLY
 * (never includes ephemeral Genius-fetched lyrics).
 */
export function computeInspirationFingerprint(params: {
  artist: string
  song: string
  lyricsExcerpt: string
}): string {
  const raw = `${params.artist.trim().toLowerCase()}|${params.song.trim().toLowerCase()}|${params.lyricsExcerpt.trim().slice(0, 120)}`
  let hash = 2166136261
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `dna_${(hash >>> 0).toString(16).padStart(8, '0')}`
}

export function formatAudioProfileLines(profile: AudioProfile | null | undefined): string {
  if (!profile) return ''
  const parts: string[] = []
  if (profile.trackArtist && profile.trackTitle) {
    parts.push(`Track: ${profile.trackArtist} — ${profile.trackTitle}`)
  } else if (profile.trackTitle) {
    parts.push(`Track: ${profile.trackTitle}`)
  }
  if (profile.albumTitle) parts.push(`Album: ${profile.albumTitle}`)
  if (typeof profile.bpm === 'number' && Number.isFinite(profile.bpm) && profile.bpm > 0) {
    const bpmText = profile.bpm % 1 === 0 ? profile.bpm.toFixed(0) : profile.bpm.toFixed(1)
    parts.push(`BPM: ${bpmText}`)
  }
  if (
    typeof profile.durationSeconds === 'number' &&
    Number.isFinite(profile.durationSeconds) &&
    profile.durationSeconds > 0
  ) {
    parts.push(`Duration: ${Math.round(profile.durationSeconds)}s`)
  }
  if (typeof profile.gain === 'number' && Number.isFinite(profile.gain)) {
    parts.push(`Gain: ${profile.gain.toFixed(2)} dB`)
  }
  if (profile.notes && profile.notes.length > 0) {
    parts.push(`Notes: ${profile.notes.join(' ')}`)
  }
  return parts.join('\n')
}

export function buildAudioProfileFromDeezer(hint: DeezerTrackHint): AudioProfile | null {
  if (isDeezerHintEmpty(hint)) return null
  const hasBpm = deezerHintHasBpm(hint)
  return {
    source: 'deezer',
    trackTitle: hint.title || undefined,
    trackArtist: hint.artistName || undefined,
    albumTitle: hint.albumTitle || undefined,
    bpm: hasBpm ? hint.bpm : null,
    durationSeconds: hint.durationSec,
    gain: hint.gainDb,
    notes: hasBpm
      ? [
          'BPM is catalog-measured; for ballads/R&B consider half-time feel if the number reads double-time.',
        ]
      : ['Deezer match found but BPM missing — estimate tempo from genre/feel and label it estimated.'],
  }
}

export function formatDnaDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function getDetectedDnaBpm(dna: InspirationDna | null | undefined): number | null {
  const bpm = dna?.audioProfile?.bpm
  if (typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0) return null
  return Math.round(bpm)
}

export function formatDnaPreviewLine(dna: InspirationDna | null | undefined): string {
  if (!dna) return ''
  const parts: string[] = []
  const bpm = getDetectedDnaBpm(dna)
  if (bpm !== null) parts.push(`${bpm} BPM`)
  const dur = dna.audioProfile?.durationSeconds
  if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
    parts.push(formatDnaDuration(dur))
  }
  const tags = (dna.musicBrainzTags ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 3)
  if (tags.length > 0) parts.push(tags.join(', '))
  return parts.join(' · ')
}

export function getDnaPhrasingNote(dna: InspirationDna | null | undefined): string | null {
  if (!dna) return null
  const cadence = getDnaCadenceNotes(dna)
  if (cadence.length > 0) return cadence[0]
  const hadExcerpt =
    Boolean(dna.pastedExcerpt?.trim()) ||
    Boolean(dna.sources?.includes('user_paste')) ||
    Boolean(dna.sources?.includes('genius'))
  if (!hadExcerpt) return null
  const craft = (dna.lyricCraft ?? []).map((s) => s.trim()).filter(Boolean)[0]
  if (craft) return craft
  return null
}

export function isInspirationDnaEmpty(dna: InspirationDna): boolean {
  return (
    !dna.summary?.trim() &&
    !(dna.vocalTags && dna.vocalTags.length > 0) &&
    !(dna.soundGrooveTags && dna.soundGrooveTags.length > 0) &&
    !(dna.cadenceNotes && dna.cadenceNotes.length > 0) &&
    !(dna.sonicPalette && dna.sonicPalette.length > 0) &&
    !(dna.lyricCraft && dna.lyricCraft.length > 0) &&
    !(dna.thematicTerritory && dna.thematicTerritory.length > 0) &&
    !dna.styleSeedHints?.trim()
  )
}

/**
 * Builds abstract Inspiration DNA from artist / song / user-pasted excerpt.
 *
 * Enrichment:
 * - MusicBrainz → public artist tags (via `/api/dna/musicbrainz`)
 * - Genius → song match + ephemeral lyrics for pattern analysis only (via `/api/dna/genius`)
 * - Deezer → measured BPM / duration / replay gain when catalogued (via `/api/dna/deezer`)
 *
 * Fetched Genius lyrics are NEVER persisted into SongIdea / InspirationDna /
 * session history / exports, and must never appear in Style or Lyrics outputs.
 */
export class InspirationDnaService {
  private readonly client: NanoGptClient
  private readonly mb: MusicBrainzClient
  private readonly genius: GeniusClient
  private readonly deezer: DeezerClient

  constructor(
    client: NanoGptClient = new NanoGptClient(),
    options: {
      musicBrainz?: MusicBrainzClient
      genius?: GeniusClient
      deezer?: DeezerClient
    } = {},
  ) {
    this.client = client
    this.mb = options.musicBrainz ?? new MusicBrainzClient()
    this.genius = options.genius ?? new GeniusClient()
    this.deezer = options.deezer ?? new DeezerClient()
  }

  /**
   * Fetch public enrichment metadata safely. Individual source failures or
   * skipped responses are swallowed so partial enrichment always succeeds.
   */
  async enrich(params: {
    artist: string
    song: string
    pastedExcerpt?: string
  }): Promise<DnaEnrichmentResult> {
    const a = params.artist.trim()
    const s = params.song.trim()
    const pasted = (params.pastedExcerpt ?? '').trim()

    let mbHint: MusicBrainzArtistHint = EMPTY_MUSICBRAINZ_HINT
    let geniusHint: GeniusSongHint = EMPTY_GENIUS_HINT
    let deezerHint: DeezerTrackHint = EMPTY_DEEZER_HINT

    const tasks: Promise<void>[] = []

    if (a) {
      tasks.push(
        this.mb
          .lookupArtist(a)
          .then((h) => {
            mbHint = h
          })
          .catch(() => {
            mbHint = EMPTY_MUSICBRAINZ_HINT
          }),
      )
    }

    if (a || s) {
      tasks.push(
        this.genius
          .lookupSong({ artist: a, song: s })
          .then((h) => {
            geniusHint = h
          })
          .catch(() => {
            geniusHint = EMPTY_GENIUS_HINT
          }),
      )
      tasks.push(
        this.deezer
          .lookupTrack({ artist: a, song: s })
          .then((h) => {
            deezerHint = h
          })
          .catch(() => {
            deezerHint = EMPTY_DEEZER_HINT
          }),
      )
    }

    await Promise.all(tasks)

    const audioProfile = buildAudioProfileFromDeezer(deezerHint)
    const sources: string[] = []
    if (!isMusicBrainzHintEmpty(mbHint)) sources.push('musicbrainz')
    if (!isGeniusHintEmpty(geniusHint)) sources.push('genius')
    if (!isDeezerHintEmpty(deezerHint)) sources.push('deezer')
    if (pasted) sources.push('user_paste')

    return {
      mbHint,
      geniusHint,
      deezerHint,
      audioProfile,
      sources,
    }
  }

  async extract(params: {
    artist: string
    song: string
    lyricsExcerpt: string
    model?: string
    onToken?: TokenCallback
    cancelToken?: PipelineCancellationToken
  }): Promise<InspirationDna> {
    params.cancelToken?.throwIfCancelled()
    const a = params.artist.trim()
    const s = params.song.trim()
    const pasted = params.lyricsExcerpt.trim()
    if (!a && !s && !pasted) {
      throw new InspirationDnaError(
        'Add an artist, song title, and/or a short lyrics excerpt first.',
      )
    }

    // Fingerprint user-facing sources only (never ephemeral Genius lyrics).
    const sourceFingerprint = computeInspirationFingerprint({
      artist: a,
      song: s,
      lyricsExcerpt: pasted,
    })

    const { mbHint, geniusHint, audioProfile, sources } = await this.enrich({
      artist: a,
      song: s,
      pastedExcerpt: pasted,
    })
    params.cancelToken?.throwIfCancelled()

    // Ephemeral in-memory only; pasted excerpt always wins over Genius lyrics.
    const analysisLyrics = pasted || (geniusHintHasLyrics(geniusHint) ? geniusHint.lyrics.trim() : '')

    const userLines: string[] = [
      'Build Inspiration DNA for an ORIGINAL new song.',
      `Reference artist: ${a || '(none)'}`,
      `Reference song title: ${s || '(none)'}`,
    ]
    if (!isMusicBrainzHintEmpty(mbHint)) {
      userLines.push(`MusicBrainz public metadata: ${formatMusicBrainzBrief(mbHint)}`)
    }
    if (!isGeniusHintEmpty(geniusHint)) {
      userLines.push(
        `Genius song match (metadata only in this line): ${formatGeniusBrief(geniusHint)}`,
      )
    }
    const audioText = formatAudioProfileLines(audioProfile)
    if (audioText) {
      userLines.push(
        'MEASURED AUDIO PROFILE (Deezer catalog — prefer these numbers over guesses for Style):',
        audioText,
      )
    }
    if (analysisLyrics) {
      const body = analysisLyrics.length > 4000 ? analysisLyrics.slice(0, 4000) : analysisLyrics
      userLines.push(
        '',
        pasted
          ? 'USER-PASTED LYRICS EXCERPT (private analysis only — extract patterns; NEVER quote or reuse lines):'
          : 'GENIUS-FETCHED LYRICS (ephemeral private analysis only — extract patterns; NEVER quote, reuse, or reproduce lines; do not mention Genius in the song text):',
        body,
      )
    }
    userLines.push(
      '',
      'Return JSON only. Prefer transferable craft + sonic traits. Use ONLY the enrichment blocks above — if Deezer/Genius/MusicBrainz is missing, do not invent a match, BPM, or album for that source. Partial sources are fine. Fold measured BPM/duration/loudness into style_seed_hints when present. If unsure, stay general in summary.',
    )

    const raw = await this.client.chat({
      system: SystemPrompts.inspirationDnaSystem(),
      user: userLines.join('\n'),
      temperature: 0.55,
      model: params.model,
      onToken: params.onToken,
      cancelToken: params.cancelToken,
    })

    try {
      const map = extractJsonObject(raw)
      const forbiddenNames = [a, s].filter(Boolean)
      const vocalTags = sanitizeNameFreeTags(
        asStringList(map.vocal_tags ?? map.vocalTags),
        forbiddenNames,
      )
      const soundGrooveTags = sanitizeNameFreeTags(
        asStringList(map.sound_groove_tags ?? map.soundGrooveTags),
        forbiddenNames,
      )
      const rawCadence = asStringList(map.cadence_notes ?? map.cadenceNotes)
      const cadenceNotes = analysisLyrics
        ? sanitizeNameFreeTags(rawCadence, forbiddenNames)
        : []

      // IMPORTANT: Intentionally do NOT copy `geniusHint.lyrics` onto the returned object.
      const dna: InspirationDna = {
        artist: a,
        songTitle: s,
        pastedExcerpt: pasted || undefined,
        sourceFingerprint,
        summary: asString(map.summary),
        vocalTags,
        soundGrooveTags,
        cadenceNotes,
        borrow: { ...DEFAULT_DNA_BORROW },
        sonicPalette: sanitizeNameFreeTags(
          asStringList(map.sonic_palette ?? map.sonicPalette),
          forbiddenNames,
        ),
        lyricCraft: sanitizeNameFreeTags(
          asStringList(map.lyric_craft ?? map.lyricCraft),
          forbiddenNames,
        ),
        thematicTerritory: asStringList(map.thematic_territory ?? map.thematicTerritory),
        avoidCopying: asStringList(map.avoid_copying ?? map.avoidCopying),
        vocalCharacter: stripReferenceNames(
          asString(map.vocal_character ?? map.vocalCharacter),
          forbiddenNames,
        ),
        productionHints: stripReferenceNames(
          asString(map.production_hints ?? map.productionHints),
          forbiddenNames,
        ),
        styleSeedHints: stripReferenceNames(
          asString(map.style_seed_hints ?? map.styleSeedHints),
          forbiddenNames,
        ),
        musicBrainzTags: sanitizeNameFreeTags([...mbHint.tags], forbiddenNames),
        sources,
        geniusUrl: geniusHint.url || undefined,
        geniusTitle: geniusHint.fullTitle || geniusHint.title || undefined,
        audioProfile: audioProfile ?? undefined,
        extractedAt: new Date().toISOString(),
      }
      if (isInspirationDnaEmpty(dna)) {
        throw new InspirationDnaError(
          'DNA extract returned empty — try a clearer artist/song or paste a short excerpt.',
        )
      }
      return dna
    } catch (err) {
      if (err instanceof InspirationDnaError) throw err
      throw new InspirationDnaError(
        `Could not parse inspiration DNA: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }
}
