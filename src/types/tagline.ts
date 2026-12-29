export type SongMode = 'generate' | 'rescue'

export type VoiceRegister =
  | 'auto'
  | 'conversational'
  | 'vernacular'
  | 'blunt'
  | 'storyteller'
  | 'poetic_restrained'

export interface GenreTemplate {
  readonly id: string
  readonly label: string
  /** Front-loaded style fragment (genre first). */
  readonly styleSeed: string
  /** Suggested exclude styles. */
  readonly excludeSeed: string
  /** Suggested section order for this genre. */
  readonly structureHint: string
  readonly verseSyllables: string
  readonly chorusSyllables: string
  readonly notes: string
}

export interface AudioProfile {
  bpm?: number | null
  durationSeconds?: number | null
  gain?: number | null
  source?: string
  trackTitle?: string
  trackArtist?: string
  albumTitle?: string
  notes?: string[]
}

export interface InspirationDnaBorrow {
  vocals: boolean
  soundGroove: boolean
  tempoBpm: boolean
  lyricCadence: boolean
}

export interface InspirationDna {
  artist: string
  songTitle: string
  pastedExcerpt?: string
  sourceFingerprint?: string
  summary?: string
  /** Strictly name-free, Suno-safe vocal blueprint tags (voice type, registers/moves, texture/delivery). */
  vocalTags?: string[]
  /** Strictly name-free, Suno-safe sound & groove tags (instruments, pocket, era/mix, dynamic arc). */
  soundGrooveTags?: string[]
  /** Strictly name-free lyric cadence notes (only when an excerpt was analyzed). */
  cadenceNotes?: string[]
  /** Which layers from this DNA to borrow into New Song generation. */
  borrow?: InspirationDnaBorrow
  sonicPalette?: string[]
  lyricCraft?: string[]
  thematicTerritory?: string[]
  vocalCharacter?: string
  productionHints?: string
  styleSeedHints?: string
  avoidCopying?: string[]
  musicBrainzTags?: string[]
  sources?: string[]
  geniusUrl?: string
  geniusTitle?: string
  audioProfile?: AudioProfile | null
  extractedAt?: string
  [key: string]: unknown
}

export type RescueModePreset = 'light_polish' | 'heavy_remaster' | 'vibe_shift'

export interface LyricRescueInput {
  title?: string
  lyrics: string
  stylePrompt?: string
  excludeStyles?: string
  originalIdea?: string
  creatorNotes?: string
  targetBpm?: number | null
  preserveStructureStrictly?: boolean
  tightenVerseLength?: boolean
  rewriteChorus?: boolean
  punchUpRhymes?: boolean
  cutCliches?: boolean
  remasterStyle?: boolean
  [key: string]: unknown
}

export interface SongIdea {
  rawIdea: string
  /** Optional real memories, timeframes, habits, spoken quotes, or raw lines to weave in / protect verbatim. */
  realDetails?: string
  /** Optional spoken voice & phrasing register (defaults to 'auto'). */
  voiceRegister?: VoiceRegister
  mode?: SongMode
  /** True when the session started from a blank session or direct Suno paste. */
  isDirectPaste?: boolean
  titleHint?: string
  referenceVibes?: string
  constraints?: string
  genre?: GenreTemplate | null
  genreId?: string | null
  moods?: string[]
  targetBpm?: number | null
  inspiration?: InspirationDna | null
  rescue?: LyricRescueInput | null
  [key: string]: unknown
}

export interface ClicheHit {
  readonly term: string
  readonly familyLabel: string
  readonly line: string
  readonly lineIndex: number
}

export interface SectionSyllableSummary {
  readonly tag: string
  readonly lineCounts: readonly number[]
  readonly min: number
  readonly max: number
  readonly avg: number
  readonly isInconsistent: boolean
}

export interface LyricFeedback {
  readonly clicheHits: readonly ClicheHit[]
  readonly syllableNotes: readonly string[]
  readonly sectionSummaries: readonly SectionSyllableSummary[]
}

export interface LockedLine {
  readonly lineIndex: number
  readonly sectionTag: string
  readonly sectionLineIndex: number
  readonly text: string
}

export type PassStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled'

export interface PipelinePass {
  readonly id: string
  readonly label: string
  readonly description: string
  readonly status: PassStatus
  readonly output: string
  readonly error?: string
  readonly modelUsed?: string
}

export interface SongVersion {
  readonly id: string
  readonly label: string
  readonly createdAt: string
  readonly title: string
  readonly lyrics: string
  readonly stylePrompt: string
  readonly excludeStyles: string
  readonly notes?: string
  readonly source?: 'initial' | 'edit' | 'refine' | 'section' | 'chat' | 'ab' | 'revert' | 'rescue'
  /** Optional ID of the AI Review whose accepted suggestions created this version. */
  readonly sourceReviewId?: string
}

export interface AbVariant {
  readonly label: string
  readonly title: string
  readonly lyrics: string
  readonly stylePrompt: string
  readonly excludeStyles: string
  readonly notes?: string
  readonly evalScore: number
  readonly evalMaxScore: number
  readonly evalPct: number
  readonly createdAt: string
}

export interface LlmJudgeSummary {
  /** Stable identifier for deduplicating and binding reviews to versions. */
  readonly id?: string
  readonly score: number
  readonly maxScore: number
  readonly summary: string
  readonly strengths: readonly string[]
  readonly fixes: readonly string[]
  readonly styleRewrite?: string
  readonly excludeRewrite?: string
  readonly titleSuggestions?: readonly string[]
  readonly ranAt: string
  /** ISO timestamp when this review was created (aliases `ranAt` for version-bound reviews). */
  readonly reviewedAt?: string
  /** ID of the SongVersion this review evaluated. */
  readonly reviewedVersionId?: string
  /** Human-readable label of the SongVersion this review evaluated. */
  readonly reviewedVersionLabel?: string
  /** ISO timestamp when suggestions from this review were accepted & applied. */
  readonly appliedAt?: string
}

export interface GenerationResult {
  title: string
  lyrics: string
  stylePrompt: string
  excludeStyles: string
  notes?: string
  /** Optional primary drafting model ID used when generating/rescuing this result. */
  draftingModel?: string
  passArtifacts?: Record<string, string>
  lockedLines?: LockedLine[]
  sunoFeedback?: string
  llmJudge?: LlmJudgeSummary | null
  abVariants?: AbVariant[]
  [key: string]: unknown
}

export interface EvalCheck {
  readonly id: string
  readonly label: string
  readonly passed: boolean
  readonly weight: number
  readonly detail: string
}

export interface EvalSummary {
  readonly score: number
  readonly maxScore: number
  readonly checks: readonly EvalCheck[]
  readonly ranAt: string
}

export interface SessionTake {
  readonly id: string
  readonly label: string
  readonly url?: string
  readonly notes?: string
  readonly createdAt: string
}

export interface GenerationSession {
  id: string
  createdAt: string
  updatedAt: string
  idea: SongIdea
  result: GenerationResult
  evalSummary?: EvalSummary | null
  /** Archived prior AI Reviews (newest first, capped at 10). */
  reviewHistory?: LlmJudgeSummary[]
  versions?: SongVersion[]
  /** Optional primary drafting model ID used when generating/rescuing this session. */
  draftingModel?: string
  pinned?: boolean
  tags?: string[]
  takes?: SessionTake[]
  [key: string]: unknown
}

export interface VibeProfile {
  id: string
  name: string
  description?: string
  styleSeed?: string
  excludeSeed?: string
  genreId?: string | null
  moods?: string[]
  voiceRegister?: VoiceRegister
  createdAt?: string
  updatedAt?: string
  [key: string]: unknown
}

export interface SongwritingDraft {
  id: string
  title: string
  targetGenreMood?: string
  lyrics: string
  boneyard?: string
  notes?: string
  bpm?: number | null
  timeSignature?: '4/4' | '3/4' | '6/8'
  createdAt: string
  updatedAt: string
  [key: string]: unknown
}

export interface VoiceMemoRecord {
  id: string
  draftId?: string | null
  title: string
  mimeType: string
  durationMs?: number
  blob: Blob
  createdAt: string
}

export interface AppSettings {
  nanogpt_model: string
  nanogpt_use_subscription: boolean
  nanogpt_split_model_enabled: boolean
  nanogpt_fast_model: string
  favorite_models: string[]
  favorite_genres: string[]
  favorite_moods: string[]
  [key: string]: unknown
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  nanogpt_model: 'openai/gpt-4o',
  nanogpt_use_subscription: true,
  nanogpt_split_model_enabled: false,
  nanogpt_fast_model: '',
  favorite_models: [],
  favorite_genres: [],
  favorite_moods: [],
}

export function createSectionSyllableSummary(params: {
  tag: string
  lineCounts: number[]
  min: number
  max: number
  avg: number
}): SectionSyllableSummary {
  const spread = params.max - params.min
  const isInconsistent = params.lineCounts.length >= 2 && spread > 4
  return {
    tag: params.tag,
    lineCounts: Object.freeze([...params.lineCounts]),
    min: params.min,
    max: params.max,
    avg: params.avg,
    isInconsistent,
  }
}

export function normalizedLockSection(lock: Pick<LockedLine, 'sectionTag'>): string {
  return lock.sectionTag.trim().toLowerCase()
}
