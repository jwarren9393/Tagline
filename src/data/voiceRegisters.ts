import type { VoiceRegister } from '@/types/tagline'

export interface VoiceRegisterOption {
  readonly id: VoiceRegister
  readonly label: string
  readonly shortHint: string
  readonly promptGuidance: string
}

export const VOICE_REGISTER_OPTIONS: readonly VoiceRegisterOption[] = [
  {
    id: 'auto',
    label: 'Auto (match genre)',
    shortHint: 'Match natural spoken phrasing to the genre and vibe',
    promptGuidance:
      'Match how a real singer in this genre and mood actually talks out loud — natural contractions, singable phrasing, never stiff textbook English.',
  },
  {
    id: 'conversational',
    label: 'Raw conversational',
    shortHint: 'Contractions, fragments, plain speech',
    promptGuidance:
      'Raw conversational human speech: everyday contractions, fragments, unfinished thoughts, direct address, and plain vocabulary — like talking across a kitchen table or in a parked car.',
  },
  {
    id: 'vernacular',
    label: 'Southern / soulful / colloquial',
    shortHint: "ain't, gonna, dropped g's (strugglin', earnin')",
    promptGuidance:
      "Southern / soulful / colloquial vernacular: natural ain't, gonna, wanna, 'cause, authentic dropped g's (strugglin', mornin', earnin', payin'), earthy rhythm and church/porch cadence — never sanitize into polite textbook English.",
  },
  {
    id: 'blunt',
    label: 'Blunt / street-level',
    shortHint: 'Short punches, zero euphemisms',
    promptGuidance:
      'Blunt / street-level delivery: short hard-hitting lines, zero euphemisms, direct confrontation, clipped everyday cadence — no soft literary cushioning.',
  },
  {
    id: 'storyteller',
    label: 'Plainspoken storyteller',
    shortHint: 'Lived timelines, quoted dialogue, grounded scenes',
    promptGuidance:
      'Plainspoken storyteller: lived timelines, real years/places, quoted spoken dialogue, grounded cause-and-effect scenes, and honest narrative turns without fancy adjectives.',
  },
  {
    id: 'poetic_restrained',
    label: 'Restrained poetic',
    shortHint: 'Sparing imagery, understatement — never purple prose',
    promptGuidance:
      'Restrained poetic voice: sparing concrete imagery and quiet understatement that still sounds singable and human — strictly zero purple prose, zero overwrought adjectives, zero boutique metaphor salads.',
  },
] as const

const VALID_VOICE_REGISTERS = new Set<string>(VOICE_REGISTER_OPTIONS.map((o) => o.id))

export function isVoiceRegister(value: unknown): value is VoiceRegister {
  return typeof value === 'string' && VALID_VOICE_REGISTERS.has(value)
}

export function normalizeVoiceRegister(value: unknown): VoiceRegister {
  return isVoiceRegister(value) ? value : 'auto'
}

export function getVoiceRegisterOption(register?: VoiceRegister | null): VoiceRegisterOption {
  const id = normalizeVoiceRegister(register)
  return VOICE_REGISTER_OPTIONS.find((o) => o.id === id) ?? VOICE_REGISTER_OPTIONS[0]
}
