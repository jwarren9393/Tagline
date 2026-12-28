/**
 * Constrained list of overused lyric cliché families.
 * These should be avoided or heavily "earned" with surrounding concrete detail.
 */
export interface ClicheFamily {
  readonly id: string
  readonly label: string
  readonly terms: readonly string[]
}

export const kClicheFamilies: readonly ClicheFamily[] = [
  {
    id: 'neon_lights',
    label: 'Neon / city glow',
    terms: [
      'neon lights',
      'neon signs',
      'city lights',
      'streetlights',
      'glowing streets',
    ],
  },
  {
    id: 'broken_heart',
    label: 'Broken heart',
    terms: [
      'broken heart',
      'heart breaks',
      'heartbreak',
      'shattered heart',
      'piece of my heart',
    ],
  },
  {
    id: 'forever',
    label: 'Forever / eternity',
    terms: [
      'forever',
      'eternity',
      'til the end of time',
      'until the end of time',
      'always and forever',
    ],
  },
  {
    id: 'fading',
    label: 'Fading / slipping away',
    terms: [
      'fading away',
      'slipping away',
      'drifting away',
      'fading light',
      'losing myself',
    ],
  },
  {
    id: 'shadows',
    label: 'Shadows / darkness',
    terms: [
      'in the shadows',
      'dancing with shadows',
      'shadows of',
      'darkness calls',
      'into the dark',
    ],
  },
  {
    id: 'rising_above',
    label: 'Rising above / overcoming',
    terms: [
      'rising above',
      'rise above',
      'overcome',
      'break free',
      'spread my wings',
      'find my way',
      'stronger than before',
    ],
  },
  {
    id: 'fire_burn',
    label: 'Fire / burning passion',
    terms: [
      'set on fire',
      'burning desire',
      'flames of',
      'fire in my',
      'burn for you',
      'ignite',
    ],
  },
  {
    id: 'rain_tears',
    label: 'Rain / tears',
    terms: [
      'tears like rain',
      'crying in the rain',
      'rain on my',
      'washed away',
      'drowning in',
    ],
  },
  {
    id: 'stars_destiny',
    label: 'Stars / destiny',
    terms: [
      'written in the stars',
      'reach for the stars',
      'star-crossed',
      'destiny calls',
      'meant to be',
      'fate brought us',
    ],
  },
  {
    id: 'empty_feelings',
    label: 'Abstract emptiness',
    terms: [
      'feel empty',
      'feeling empty',
      'hollow inside',
      'void inside',
      'numb',
      'lost without you',
      'nothing without you',
    ],
  },
  {
    id: 'dreams_chase',
    label: 'Chasing dreams',
    terms: [
      'chase my dreams',
      'chasing dreams',
      'follow my dreams',
      'dreams come true',
      'living the dream',
    ],
  },
  {
    id: 'midnight',
    label: 'Generic midnight / city mood board',
    terms: [
      'midnight hour',
      'at midnight',
      'past midnight',
      'dead of night',
      'midnight city',
      'lonely streets',
      'empty streets',
      'city never sleeps',
      'neon rivers',
      'skyscrapers bleed',
      'urban jungle',
    ],
  },
  {
    id: 'whisper_secrets',
    label: 'Whispers / secrets',
    terms: [
      'whisper secrets',
      'secrets in the',
      'whispers in the dark',
      'untold secrets',
    ],
  },
  {
    id: 'soulmate',
    label: 'Soul / soulmate',
    terms: [
      'soulmate',
      'two souls',
      'soul to soul',
      'touch my soul',
      'deep in my soul',
    ],
  },
  {
    id: 'ai_kitchen_pastiche',
    label: 'AI kitchen / room pastiche',
    terms: [
      'cold linoleum',
      'linoleum',
      'fluorescent',
      'coffee rings',
      'bitter and sweet',
      'pine-sol',
      'pinesol',
      'yellow bulb',
      'stove still on',
      'refrigerator humming',
      'rain ticking',
      "kettle won't",
      'kitchen light',
    ],
  },
  {
    id: 'ai_recovery_diary',
    label: 'AI recovery-diary cosplay',
    terms: [
      'trembling hand',
      'mirror fog',
      'rubber band',
      'counting the days',
      'count the days',
      "math don't balance",
      'finally exhaled',
      'walking toward my name',
      'one foot, then the other',
      'amends come slow',
      'wrote "day',
    ],
  },
  {
    id: 'ai_metaphor_salad',
    label: 'AI metaphor salad',
    terms: [
      'uphill in the sand',
      'thick, gray haze',
      'thick gray haze',
      'heavy sky',
      'old ghost stays',
      "payin' back time",
      'paying back time',
      'worry dry',
    ],
  },
  {
    id: 'ai_identity_mirror',
    label: 'AI bathroom / identity-mirror pastiche',
    terms: [
      'cold tile',
      'bathroom fan',
      'traced the mirror',
      'mirror edge',
      'steam clears',
      "steam's clearing",
      'old id',
      'cracked leather',
      'shedding a role',
      "house that's not my home",
      'same tired face',
      "leaning in, i'm leaning in",
    ],
  },
  {
    id: 'ai_phoenix_stack',
    label: 'AI phoenix / ashes synonym stack',
    terms: [
      'from the ashes',
      'born again',
      'rising in the fire',
      'wings unfold',
      'burning gold',
      'phoenix rising',
      'rise from the ashes',
      'out of the ashes',
    ],
  },
  {
    id: 'ai_workshop_filler',
    label: 'AI workshop filler / boutique nouns',
    terms: [
      'dust of our departure',
      'hollow of this empty room',
      'miles of the silence',
      'secret current',
      'lead back into gold',
      'nectar in the heat',
      'truth in the searing',
      'jagged line across the dark',
      'seasons of our winter',
    ],
  },
]

/** Flat list of terms for prompt injection and local scanning. */
export function getAllClicheTerms(): readonly string[] {
  return kClicheFamilies.flatMap((f) => f.terms)
}
