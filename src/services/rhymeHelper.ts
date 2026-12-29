import { SyllableAnalyzer } from '@/services/syllableAnalyzer'

export interface RhymeSuggestions {
  readonly query: string
  readonly perfectRhymes: readonly string[]
  readonly slantRhymes: readonly string[]
  readonly synonymsBySyllables: Readonly<Record<number, readonly string[]>>
  readonly isEmpty: boolean
  readonly error?: string
}

const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['love', 'adore', 'cherish', 'devotion', 'affection', 'desire', 'passion'],
  ['pain', 'ache', 'hurt', 'sting', 'agony', 'sorrow', 'misery', 'heartache'],
  ['night', 'dark', 'dusk', 'midnight', 'evening', 'twilight', 'shadows'],
  ['light', 'glow', 'shine', 'spark', 'beam', 'flame', 'radiance', 'glimmer'],
  ['fast', 'quick', 'swift', 'rapid', 'rushing', 'racing', 'hurried'],
  ['slow', 'calm', 'soft', 'gentle', 'quiet', 'steady', 'unhurried'],
  ['sad', 'blue', 'down', 'low', 'heavy', 'lonely', 'broken', 'hollow'],
  ['happy', 'glad', 'bright', 'warm', 'golden', 'alive', 'elated', 'joyful'],
  ['walk', 'step', 'stroll', 'wander', 'drift', 'pace', 'ramble', 'march'],
  ['run', 'sprint', 'race', 'dash', 'rush', 'bolt', 'hurry', 'fly'],
  ['look', 'see', 'stare', 'gaze', 'glance', 'watch', 'notice', 'behold'],
  ['talk', 'speak', 'say', 'tell', 'whisper', 'murmur', 'confess', 'shout'],
  ['cry', 'weep', 'sob', 'tear', 'ache', 'wail', 'breakdown'],
  ['break', 'crack', 'split', 'shatter', 'fracture', 'crumble', 'collapse'],
  ['hold', 'keep', 'grip', 'clutch', 'grasp', 'embrace', 'cradle'],
  ['leave', 'go', 'fade', 'drift', 'vanish', 'depart', 'escape', 'disappear'],
  ['stay', 'wait', 'linger', 'remain', 'bide', 'stand', 'endure'],
  ['cold', 'chill', 'numb', 'icy', 'frozen', 'bitter', 'frigid'],
  ['hot', 'warm', 'burn', 'fierce', 'blazing', 'burning', 'fiery'],
  ['home', 'house', 'room', 'place', 'shelter', 'harbor', 'haven'],
  ['road', 'street', 'lane', 'path', 'way', 'highway', 'alley', 'avenue'],
  ['dream', 'hope', 'wish', 'vision', 'fantasy', 'mirage', 'memory'],
  ['heart', 'soul', 'chest', 'core', 'spirit', 'pulse', 'center'],
  ['fear', 'dread', 'panic', 'terror', 'worry', 'tremble', 'shadow'],
  ['strong', 'bold', 'fierce', 'tough', 'steady', 'mighty', 'unbroken'],
  ['alone', 'solo', 'lone', 'apart', 'stranded', 'isolated', 'solitary'],
  ['fire', 'flame', 'spark', 'blaze', 'ember', 'inferno', 'wildfire'],
  ['rain', 'storm', 'pour', 'drizzle', 'downpour', 'thunder', 'deluge'],
  ['song', 'tune', 'track', 'hymn', 'ballad', 'melody', 'anthem', 'chorus'],
  ['old', 'worn', 'aged', 'faded', 'vintage', 'ancient', 'weathered'],
  ['new', 'fresh', 'young', 'clean', 'brand-new', 'modern', 'unwritten'],
]

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

function normalizeQuery(rawWord: string): string {
  return rawWord.trim().toLowerCase().replace(/[^a-z'-]/g, '')
}

function getSynonymsBySyllables(word: string): Readonly<Record<number, readonly string[]>> {
  const synMap: Record<number, string[]> = {}
  for (const group of SYNONYM_GROUPS) {
    if (group.includes(word)) {
      for (const syn of group) {
        if (syn === word) continue
        const syl = clamp(SyllableAnalyzer.countWord(syn), 1, 6)
        if (!synMap[syl]) synMap[syl] = []
        if (!synMap[syl].includes(syn)) {
          synMap[syl].push(syn)
        }
      }
    }
  }

  const sortedSynMap: Record<number, readonly string[]> = {}
  for (const key of Object.keys(synMap)
    .map(Number)
    .sort((a, b) => a - b)) {
    sortedSynMap[key] = synMap[key]
  }
  return sortedSynMap
}

function dedupeLists(
  query: string,
  rawPerfect: unknown,
  rawSlant: unknown,
): { perfectRhymes: string[]; slantRhymes: string[] } {
  const perfectSet = new Set<string>()
  const perfectRhymes: string[] = []
  if (Array.isArray(rawPerfect)) {
    for (const item of rawPerfect) {
      if (typeof item !== 'string') continue
      const w = item.trim().toLowerCase()
      if (!w || w === query || perfectSet.has(w)) continue
      perfectSet.add(w)
      perfectRhymes.push(w)
    }
  }

  const slantSet = new Set<string>()
  const slantRhymes: string[] = []
  if (Array.isArray(rawSlant)) {
    for (const item of rawSlant) {
      if (typeof item !== 'string') continue
      const w = item.trim().toLowerCase()
      if (!w || w === query || perfectSet.has(w) || slantSet.has(w)) continue
      slantSet.add(w)
      slantRhymes.push(w)
    }
  }

  return { perfectRhymes, slantRhymes }
}

/**
 * Songwriting rhyme helper backed by `/api/rhymes` (Datamuse phonetic proxy)
 * plus local syllable-grouped synonyms.
 */
export const RhymeHelper = {
  normalizeQuery,

  getSynonyms(rawWord: string): Readonly<Record<number, readonly string[]>> {
    const word = normalizeQuery(rawWord)
    if (!word) return {}
    return getSynonymsBySyllables(word)
  },

  async lookup(rawWord: string, signal?: AbortSignal): Promise<RhymeSuggestions> {
    const word = normalizeQuery(rawWord)
    if (!word) {
      return {
        query: '',
        perfectRhymes: [],
        slantRhymes: [],
        synonymsBySyllables: {},
        isEmpty: true,
      }
    }

    const synonymsBySyllables = getSynonymsBySyllables(word)

    try {
      const response = await fetch(`/api/rhymes?word=${encodeURIComponent(word)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      })

      if (!response.ok) {
        return {
          query: word,
          perfectRhymes: [],
          slantRhymes: [],
          synonymsBySyllables,
          isEmpty: Object.keys(synonymsBySyllables).length === 0,
          error:
            response.status >= 500
              ? 'Rhyme service is temporarily unavailable. Check your connection and try again.'
              : 'Could not look up rhymes for that word.',
        }
      }

      const data = (await response.json()) as {
        perfectRhymes?: unknown
        slantRhymes?: unknown
      }
      const { perfectRhymes, slantRhymes } = dedupeLists(
        word,
        data.perfectRhymes,
        data.slantRhymes,
      )

      return {
        query: word,
        perfectRhymes,
        slantRhymes,
        synonymsBySyllables,
        isEmpty:
          perfectRhymes.length === 0 &&
          slantRhymes.length === 0 &&
          Object.keys(synonymsBySyllables).length === 0,
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err
      }
      return {
        query: word,
        perfectRhymes: [],
        slantRhymes: [],
        synonymsBySyllables,
        isEmpty: Object.keys(synonymsBySyllables).length === 0,
        error: 'Rhyme lookup requires an internet connection. Try again when you are back online.',
      }
    }
  },
} as const
