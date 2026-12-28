import { SyllableAnalyzer } from '@/services/syllableAnalyzer'

export interface RhymeSuggestions {
  readonly query: string
  readonly perfectRhymes: readonly string[]
  readonly slantRhymes: readonly string[]
  readonly synonymsBySyllables: Readonly<Record<number, readonly string[]>>
  readonly isEmpty: boolean
}

const RHYME_FAMILIES: Readonly<Record<string, readonly string[]>> = {
  ight: [
    'night', 'light', 'bright', 'sight', 'fight', 'right', 'tight',
    'flight', 'might', 'white', 'tonight', 'alright', 'midnight', 'ignite',
  ],
  ay: [
    'day', 'way', 'stay', 'say', 'play', 'gray', 'away', 'today', 'pray',
    'sway', 'fade', 'break', 'may', 'pay', 'stray', 'replay',
  ],
  ow: [
    'know', 'go', 'show', 'slow', 'glow', 'low', 'grow', 'flow', 'below',
    'echo', 'shadow', 'window', 'tomorrow', 'alone', 'home',
  ],
  ime: [
    'time', 'rhyme', 'climb', 'dime', 'prime', 'crime', 'chime', 'sublime',
    'line', 'mine', 'shine', 'fine', 'wine',
  ],
  ine: [
    'line', 'mine', 'shine', 'fine', 'wine', 'pine', 'sign', 'design',
    'divine', 'align', 'define', 'time', 'rhyme',
  ],
  art: [
    'heart', 'part', 'start', 'apart', 'smart', 'chart', 'dart', 'dark',
    'spark', 'mark', 'hard',
  ],
  ire: [
    'fire', 'wire', 'higher', 'desire', 'tire', 'choir', 'liar', 'inspire',
    'empire', 'admire',
  ],
  one: [
    'alone', 'stone', 'bone', 'home', 'phone', 'tone', 'zone', 'throne',
    'unknown', 'own', 'grown', 'shown', 'blown',
  ],
  ain: [
    'rain', 'pain', 'train', 'chain', 'stain', 'vein', 'brain', 'remain',
    'again', 'lane', 'plane', 'name', 'same', 'flame',
  ],
  ame: [
    'name', 'same', 'flame', 'game', 'blame', 'shame', 'frame', 'claim',
    'tame', 'aim', 'came',
  ],
  ake: [
    'break', 'make', 'take', 'wake', 'shake', 'ache', 'fake', 'lake',
    'mistake', 'awake', 'heartbreak',
  ],
  all: [
    'fall', 'call', 'wall', 'all', 'tall', 'small', 'hall', 'stall',
    'recall', 'hold', 'cold', 'gold',
  ],
  old: [
    'cold', 'hold', 'gold', 'told', 'old', 'bold', 'sold', 'fold',
    'unfold', 'control', 'soul', 'roll',
  ],
  oul: [
    'soul', 'control', 'roll', 'whole', 'goal', 'toll', 'cold', 'hold',
    'gold',
  ],
  ear: [
    'hear', 'near', 'fear', 'tear', 'clear', 'year', 'dear', 'disappear',
    'here', 'there', 'air', 'care',
  ],
  air: [
    'air', 'care', 'dare', 'fair', 'hair', 'pair', 'share', 'stare',
    'swear', 'tear', 'wear', 'where', 'there', 'prayer',
  ],
  ove: [
    'love', 'above', 'dove', 'glove', 'shove', 'of', 'enough', 'rough',
    'tough',
  ],
  ee: [
    'free', 'see', 'me', 'be', 'tree', 'key', 'sea', 'knee', 'degree',
    'believe', 'leave', 'breathe',
  ],
  eep: [
    'deep', 'sleep', 'keep', 'weep', 'sweep', 'cheap', 'leap', 'steep',
    'asleep',
  ],
  ide: [
    'side', 'ride', 'hide', 'wide', 'pride', 'slide', 'tide', 'inside',
    'outside', 'collide', 'decide', 'divide',
  ],
  ound: [
    'sound', 'ground', 'found', 'round', 'bound', 'pound', 'around',
    'down', 'town', 'drown', 'crown',
  ],
  own: [
    'down', 'town', 'drown', 'crown', 'brown', 'frown', 'around', 'sound',
    'ground',
  ],
  and: [
    'hand', 'stand', 'land', 'sand', 'band', 'brand', 'plan', 'man',
    'understand',
  ],
  end: [
    'end', 'friend', 'bend', 'mend', 'send', 'spend', 'tend', 'pretend',
    'defend', 'depend',
  ],
  ing: [
    'sing', 'ring', 'wing', 'bring', 'king', 'spring', 'string', 'swing',
    'thing', 'everything', 'nothing',
  ],
  ong: [
    'song', 'long', 'strong', 'wrong', 'belong', 'along', 'gone', 'on',
  ],
  ue: [
    'true', 'blue', 'you', 'through', 'new', 'do', 'who', 'view', 'knew',
    'flew', 'crew',
  ],
  urn: [
    'burn', 'turn', 'learn', 'return', 'yearn', 'earn',
  ],
  ust: [
    'dust', 'rust', 'trust', 'must', 'just', 'crust', 'rush', 'crush',
  ],
  ash: [
    'crash', 'flash', 'ash', 'dash', 'smash', 'trash', 'glass', 'pass',
    'fast', 'last',
  ],
  ore: [
    'more', 'door', 'floor', 'before', 'core', 'pour', 'roar', 'sore',
    'shore', 'war', 'anymore',
  ],
  ace: [
    'face', 'place', 'space', 'grace', 'trace', 'chase', 'race', 'base',
    'case', 'embrace',
  ],
  ood: [
    'good', 'hood', 'stood', 'wood', 'understood', 'blood', 'flood', 'mud',
  ],
  eat: [
    'beat', 'heat', 'street', 'sweet', 'meet', 'feet', 'seat', 'repeat',
    'complete', 'retreat',
  ],
  ost: [
    'lost', 'cost', 'ghost', 'most', 'almost', 'post', 'coast',
  ],
  ate: [
    'late', 'wait', 'fate', 'gate', 'hate', 'state', 'weight', 'straight',
    'great', 'break',
  ],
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

function rhymeTail(word: string): string {
  const m = /[aeiouy]+[bcdfghjklmnpqrstvwxz]*$/.exec(word)
  if (m) return m[0]
  return word.length >= 2 ? word.slice(word.length - 2) : word
}

function vowelNucleus(value: string): string {
  const m = /[aeiouy]+/.exec(value)
  return m ? m[0] : ''
}

function sharesRhymeTail(a: string, b: string, familyKey: string): boolean {
  if (a.endsWith(familyKey) && b.endsWith(familyKey)) return true
  const ta = rhymeTail(a)
  const tb = rhymeTail(b)
  return ta.length >= 2 && ta === tb
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

/**
 * Fast, offline songwriting rhyme and syllable-grouped synonym helper.
 */
export const RhymeHelper = {
  lookup(rawWord: string): RhymeSuggestions {
    const word = rawWord.trim().toLowerCase().replace(/[^a-z']/g, '')
    if (!word) {
      return {
        query: '',
        perfectRhymes: [],
        slantRhymes: [],
        synonymsBySyllables: {},
        isEmpty: true,
      }
    }

    const perfect = new Set<string>()
    const slant = new Set<string>()
    let matchedKey: string | null = null

    for (const [key, words] of Object.entries(RHYME_FAMILIES)) {
      if (words.includes(word)) {
        matchedKey = key
        for (const candidate of words) {
          if (candidate === word) continue
          if (sharesRhymeTail(word, candidate, key)) {
            perfect.add(candidate)
          } else {
            slant.add(candidate)
          }
        }
      }
    }

    if (matchedKey === null) {
      const tail = rhymeTail(word)
      const wordNucleus = vowelNucleus(word)
      for (const [key, words] of Object.entries(RHYME_FAMILIES)) {
        if (word.endsWith(key) || (tail.length >= 2 && key.endsWith(tail))) {
          for (const candidate of words) {
            if (candidate !== word) perfect.add(candidate)
          }
        } else if (wordNucleus && vowelNucleus(key) === wordNucleus) {
          for (const candidate of words.slice(0, 5)) {
            if (candidate !== word) slant.add(candidate)
          }
        }
      }
    } else {
      const nucleus = vowelNucleus(matchedKey)
      if (nucleus) {
        for (const [key, words] of Object.entries(RHYME_FAMILIES)) {
          if (key === matchedKey) continue
          if (vowelNucleus(key) === nucleus) {
            for (const candidate of words.slice(0, 4)) {
              if (candidate !== word && !perfect.has(candidate)) {
                slant.add(candidate)
              }
            }
          }
        }
      }
    }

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

    const perfectRhymes = [...perfect].slice(0, 18)
    const slantRhymes = [...slant].slice(0, 14)

    return {
      query: word,
      perfectRhymes,
      slantRhymes,
      synonymsBySyllables: sortedSynMap,
      isEmpty:
        perfectRhymes.length === 0 &&
        slantRhymes.length === 0 &&
        Object.keys(sortedSynMap).length === 0,
    }
  },
} as const
