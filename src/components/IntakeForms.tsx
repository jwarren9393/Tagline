import { useEffect, useMemo, useState } from 'react'
import {
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  Dna,
  Loader2,
  RotateCcw,
  Sparkles,
  Star,
  Wand2,
  X,
} from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
import { CollapsibleSection } from '@/components/CollapsibleSection'
import {
  FieldWandSheet,
  WandButton,
  type FieldWandRequest,
} from '@/components/FieldWandSheet'
import { GlossaryButton, GlossarySheet } from '@/components/GlossarySheet'
import {
  ReviewChangesSheet,
  type PendingSongChange,
} from '@/components/ReviewChangesSheet'
import { VibeVaultSheet } from '@/components/VibeVaultSheet'
import { genreById, genresOrdered, moodsOrdered } from '@/data/genreTemplates'
import { appendStyleTerm, findGlossaryEntry } from '@/data/musicGlossary'
import {
  VOICE_REGISTER_OPTIONS,
  getVoiceRegisterOption,
  normalizeVoiceRegister,
} from '@/data/voiceRegisters'
import { db, getSettings, saveSettings } from '@/db/taglineDb'
import {
  GlossaryService,
  getCachedGlossaryExplanation,
  type GlossaryAiExplanation,
} from '@/services/glossaryService'
import {
  buildDnaVibeSeed,
  dnaHasLayerData,
  formatDnaPreviewLine,
  getDetectedDnaBpm,
  getDnaCadenceNotes,
  getDnaPhrasingNote,
  getDnaSoundGrooveTags,
  getDnaVocalTags,
  resolveDnaBorrow,
} from '@/services/inspirationDnaService'
import {
  RESCUE_MODE_PRESETS,
  matchRescuePreset,
} from '@/services/lyricPipeline'
import {
  formatCadenceHintChip,
  resolveCadenceBudgetForIdea,
  resolveCadenceBudgetForRescue,
} from '@/services/cadenceBudget'
import type {
  InspirationDna,
  InspirationDnaBorrow,
  LyricRescueInput,
  SongIdea,
  VibeProfile,
} from '@/types/tagline'

const RESCUE_INTENT_STARTERS = [
  'More emotional punch',
  'Better end rhymes',
  'Suno rushed Verse 2',
  'Strip AI phrasing',
] as const

interface AmberSwitchRowProps {
  id: string
  checked: boolean
  title: string
  subtitle: string
  onToggle: (next: boolean) => void
}

function AmberSwitchRow({ id, checked, title, subtitle, onToggle }: AmberSwitchRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 border-b border-line/60 last:border-b-0">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <div className="text-sm font-medium text-text">{title}</div>
        <div className="text-xs text-text-muted mt-0.5">{subtitle}</div>
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onToggle(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
          checked ? 'bg-amber' : 'bg-line'
        }`}
      >
        <span
          className={`block h-4 w-4 rounded-full bg-ink transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  )
}

interface NewSongIntakeProps {
  idea: SongIdea
  onChange: (next: SongIdea) => void
  onReset?: () => void
  hasActiveSession?: boolean
  onSubmit: () => void
  running: boolean
  onProposeChange?: (change: PendingSongChange) => void
  onExtractDna?: (params: {
    artist: string
    song: string
    lyricsExcerpt: string
  }) => Promise<InspirationDna>
  glossaryService?: GlossaryService
}

export function NewSongIntake({
  idea,
  onChange,
  onReset,
  hasActiveSession = false,
  onSubmit,
  running,
  onProposeChange,
  onExtractDna,
  glossaryService,
}: NewSongIntakeProps) {
  const selectedMoods = idea.moods ?? []
  const [favoriteGenres, setFavoriteGenres] = useState<string[]>([])
  const [favoriteMoods, setFavoriteMoods] = useState<string[]>([])
  const [draftModelId, setDraftModelId] = useState<string>('')
  const [moodPickerOpen, setMoodPickerOpen] = useState(false)
  const [vibeVaultOpen, setVibeVaultOpen] = useState(false)
  const [dnaBusy, setDnaBusy] = useState(false)
  const [dnaError, setDnaError] = useState<string | null>(null)
  const [dnaSaveNotice, setDnaSaveNotice] = useState<string | null>(null)
  const [selectedDnaTag, setSelectedDnaTag] = useState<string | null>(null)
  const [tagAiLoading, setTagAiLoading] = useState(false)
  const [tagAiError, setTagAiError] = useState<string | null>(null)
  const [tagAiResult, setTagAiResult] = useState<Record<string, GlossaryAiExplanation>>({})
  const [glossaryOpen, setGlossaryOpen] = useState(false)
  const [glossaryQuery, setGlossaryQuery] = useState('')
  const [wandRequest, setWandRequest] = useState<FieldWandRequest | null>(null)
  const [localPendingChange, setLocalPendingChange] = useState<PendingSongChange | null>(null)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)

  const resolvedGlossaryService = useMemo(
    () => glossaryService ?? new GlossaryService(),
    [glossaryService],
  )

  const handlePropose = (change: PendingSongChange) => {
    if (onProposeChange) {
      onProposeChange(change)
      return
    }
    setLocalPendingChange(change)
  }

  useEffect(() => {
    let active = true
    void (async () => {
      const settings = await getSettings()
      if (!active) return
      setFavoriteGenres(settings.favorite_genres)
      setFavoriteMoods(settings.favorite_moods)
      setDraftModelId(settings.nanogpt_model)
    })()
    return () => {
      active = false
    }
  }, [])

  const draftModelShortName = useMemo(() => {
    const trimmed = draftModelId.trim()
    if (!trimmed) return ''
    return trimmed.split('/').pop() || trimmed
  }, [draftModelId])

  const cadenceHintChip = useMemo(
    () => formatCadenceHintChip(resolveCadenceBudgetForIdea(idea)),
    [idea],
  )

  const favGenreSet = useMemo(() => new Set(favoriteGenres), [favoriteGenres])
  const favMoodSet = useMemo(() => new Set(favoriteMoods), [favoriteMoods])
  const sortedGenres = useMemo(() => genresOrdered(favGenreSet), [favGenreSet])
  const sortedMoods = useMemo(() => moodsOrdered(favMoodSet), [favMoodSet])

  const dna = idea.inspiration ?? null
  const dnaArtist = dna?.artist ?? ''
  const dnaSong = dna?.songTitle ?? ''
  const dnaExcerpt = dna?.pastedExcerpt ?? ''
  const detectedDnaBpm = getDetectedDnaBpm(dna)
  const dnaPreviewLine = formatDnaPreviewLine(dna)
  const dnaPhrasingNote = getDnaPhrasingNote(dna)
  const dnaVocalTags = getDnaVocalTags(dna)
  const dnaSoundGrooveTags = getDnaSoundGrooveTags(dna)
  const dnaCadenceNotes = getDnaCadenceNotes(dna)
  const dnaBorrow = resolveDnaBorrow(dna)
  const dnaLayers = dnaHasLayerData(dna)
  const hasDnaPreview = Boolean(
    dna?.summary ||
      dnaPreviewLine ||
      dnaPhrasingNote ||
      dnaVocalTags.length > 0 ||
      dnaSoundGrooveTags.length > 0 ||
      dnaCadenceNotes.length > 0 ||
      dna?.audioProfile ||
      (dna?.musicBrainzTags?.length ?? 0) > 0,
  )
  const canAnalyzeDna =
    Boolean(onExtractDna) &&
    !dnaBusy &&
    !running &&
    (dnaArtist.trim().length > 0 ||
      dnaSong.trim().length > 0 ||
      dnaExcerpt.trim().length > 0)

  function toggleMood(mood: string) {
    const next = selectedMoods.includes(mood)
      ? selectedMoods.filter((m) => m !== mood)
      : [...selectedMoods, mood]
    onChange({ ...idea, moods: next })
  }

  async function toggleFavoriteGenre(genreId: string) {
    const next = favGenreSet.has(genreId)
      ? favoriteGenres.filter((id) => id !== genreId)
      : [...favoriteGenres, genreId]
    setFavoriteGenres(next)
    await saveSettings({ favorite_genres: next })
  }

  async function toggleFavoriteMood(mood: string) {
    const next = favMoodSet.has(mood)
      ? favoriteMoods.filter((m) => m !== mood)
      : [...favoriteMoods, mood]
    setFavoriteMoods(next)
    await saveSettings({ favorite_moods: next })
  }

  function updateInspirationField(patch: Partial<InspirationDna>) {
    const next: InspirationDna = {
      artist: dna?.artist ?? '',
      songTitle: dna?.songTitle ?? '',
      ...dna,
      ...patch,
    }
    const empty =
      !next.artist.trim() &&
      !next.songTitle.trim() &&
      !(next.pastedExcerpt ?? '').trim() &&
      !(next.summary ?? '').trim()
    onChange({ ...idea, inspiration: empty ? null : next })
  }

  function toggleDnaBorrow(layer: keyof InspirationDnaBorrow) {
    if (!dna) return
    updateInspirationField({
      borrow: {
        ...dnaBorrow,
        [layer]: !dnaBorrow[layer],
      },
    })
  }

  async function handleSaveDnaToVibeVault() {
    if (!dna) return
    const styleSeed = buildDnaVibeSeed(dna)
    if (!styleSeed) {
      setDnaError('No extracted vocal or sound tags available to save yet.')
      return
    }
    const now = new Date().toISOString()
    const baseName =
      idea.titleHint?.trim() ||
      (dna.songTitle?.trim() ? `${dna.songTitle.trim()} Blueprint` : '') ||
      (dna.artist?.trim() ? `${dna.artist.trim()} Blueprint` : '') ||
      'DNA Vibe Blueprint'
    const profile: VibeProfile = {
      id: `vibe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: baseName,
      description: 'Saved from Inspiration DNA (name-free vocal + sound/groove tags)',
      styleSeed,
      genreId: idea.genreId ?? null,
      moods: idea.moods ?? [],
      ...(idea.voiceRegister && idea.voiceRegister !== 'auto'
        ? { voiceRegister: idea.voiceRegister }
        : {}),
      createdAt: now,
      updatedAt: now,
    }
    await db.vibeVault.put(profile)
    setDnaError(null)
    setDnaSaveNotice(`Saved “${profile.name}” to Vibe Vault.`)
  }

  function handleSelectDnaTag(tag: string) {
    setTagAiError(null)
    setSelectedDnaTag((curr) => (curr === tag ? null : tag))
  }

  async function handleExplainDnaTag(tag: string) {
    const key = tag.trim().toLowerCase()
    const cached = tagAiResult[key] ?? getCachedGlossaryExplanation(tag)
    if (cached) {
      setTagAiResult((prev) => ({ ...prev, [key]: cached }))
      setTagAiError(null)
      return
    }
    const localEntry = findGlossaryEntry(tag)
    setTagAiLoading(true)
    setTagAiError(null)
    try {
      const explained = await resolvedGlossaryService.explainTerm({
        term: tag,
        category: localEntry?.category,
        localMeaning: localEntry?.meaning,
      })
      setTagAiResult((prev) => ({ ...prev, [key]: explained }))
    } catch (err) {
      setTagAiError(err instanceof Error ? err.message : 'Could not fetch AI explanation.')
    } finally {
      setTagAiLoading(false)
    }
  }

  function openGlossaryForTerm(term = '') {
    setGlossaryQuery(term)
    setGlossaryOpen(true)
  }

  async function handleAnalyzeDna() {
    if (!onExtractDna || !canAnalyzeDna) return
    setDnaBusy(true)
    setDnaError(null)
    setDnaSaveNotice(null)
    setSelectedDnaTag(null)
    try {
      const extracted = await onExtractDna({
        artist: dnaArtist,
        song: dnaSong,
        lyricsExcerpt: dnaExcerpt,
      })
      onChange({ ...idea, inspiration: extracted })
    } catch (err) {
      setDnaError(err instanceof Error ? err.message : 'Could not extract Inspiration DNA.')
    } finally {
      setDnaBusy(false)
    }
  }

  function handleApplyVibe(vibe: VibeProfile) {
    const matchedGenre = vibe.genreId ? (genreById(vibe.genreId) ?? null) : idea.genre ?? null
    const mergedMoods = vibe.moods && vibe.moods.length > 0 ? vibe.moods : idea.moods ?? []
    onChange({
      ...idea,
      referenceVibes: vibe.styleSeed ?? idea.referenceVibes ?? '',
      genreId: matchedGenre?.id ?? idea.genreId ?? null,
      genre: matchedGenre,
      moods: mergedMoods,
      voiceRegister: vibe.voiceRegister ?? idea.voiceRegister ?? 'auto',
    })
  }

  const hasNewContent = Boolean(
    idea.rawIdea.trim() ||
      (idea.realDetails ?? '').trim() ||
      (idea.voiceRegister && idea.voiceRegister !== 'auto') ||
      (idea.titleHint ?? '').trim() ||
      (idea.referenceVibes ?? '').trim() ||
      (idea.constraints ?? '').trim() ||
      idea.genreId ||
      idea.genre ||
      selectedMoods.length > 0 ||
      (idea.targetBpm !== null && idea.targetBpm !== undefined) ||
      idea.inspiration,
  )
  const hasClearableContent = hasNewContent || hasActiveSession

  function performClear() {
    setConfirmClearOpen(false)
    setDnaError(null)
    setDnaSaveNotice(null)
    setSelectedDnaTag(null)
    setTagAiError(null)
    setMoodPickerOpen(false)
    if (onReset) {
      onReset()
      return
    }
    onChange({
      rawIdea: '',
      realDetails: '',
      voiceRegister: 'auto',
      mode: 'generate',
      titleHint: '',
      referenceVibes: '',
      constraints: '',
      genre: null,
      genreId: null,
      moods: [],
      targetBpm: null,
      inspiration: null,
    })
  }

  function handleClear() {
    if (hasClearableContent) {
      setConfirmClearOpen(true)
      return
    }
    performClear()
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1 pt-1 pb-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-amber leading-tight">
              Tagline
            </h1>
            <p className="text-sm text-text-muted mt-1 leading-relaxed">
              Turn a rough song idea into Suno-ready lyrics and a front-loaded style prompt.
            </p>
          </div>
          <button
            type="button"
            disabled={running || idea.rawIdea.trim().length === 0}
            onClick={onSubmit}
            aria-label="Generate Suno-ready output"
            title="Generate Suno-ready output"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber text-ink transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer mt-0.5"
          >
            {running ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Sparkles className="h-5 w-5" />
            )}
          </button>
        </div>
        {draftModelShortName && (
          <div className="flex justify-end">
            <span
              title={`Active lyric-draft model: ${draftModelId}`}
              className="font-mono text-[10px] text-text-muted truncate max-w-full"
            >
              Drafting: {draftModelShortName}
            </span>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="new-raw-idea" className="block text-xs font-medium text-text">
            Song idea
          </label>
          <WandButton
            label="Song idea"
            disabled={running}
            onClick={() =>
              setWandRequest({
                field: 'idea',
                label: 'Song idea',
                currentValue: idea.rawIdea,
                context: {
                  title: idea.titleHint,
                  genreLabel: idea.genre?.label,
                  moods: idea.moods,
                  targetBpm: idea.targetBpm,
                  referenceVibes: idea.referenceVibes,
                  constraints: idea.constraints,
                  realDetails: idea.realDetails,
                  voiceRegister: idea.voiceRegister,
                },
                onApplyValue: (nextVal) => onChange({ ...idea, rawIdea: nextVal }),
              })
            }
          />
        </div>
        <AutoGrowTextarea
          id="new-raw-idea"
          minRows={3}
          value={idea.rawIdea}
          onChange={(e) => onChange({ ...idea, rawIdea: e.target.value })}
          placeholder="e.g., Waiting in a parked car outside her diner after we both said too much…"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="new-real-details" className="block text-xs font-medium text-text-muted">
          Real details / lines to weave in (optional)
        </label>
        <AutoGrowTextarea
          id="new-real-details"
          minRows={2}
          value={idea.realDetails ?? ''}
          onChange={(e) => onChange({ ...idea, realDetails: e.target.value })}
          placeholder="Optional: a real memory, timeframe (e.g. 'ten years'), a habit, a quote someone actually said, or raw lines to protect verbatim..."
        />
        <p className="text-[11px] text-text-muted leading-relaxed">
          Even 1–2 messy real specifics (a timeframe, spoken quote, or raw line) dramatically beats generic AI props.
        </p>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="new-title-hint" className="block text-xs font-medium text-text-muted">
            Title hint (optional)
          </label>
          <WandButton
            label="Title hint"
            disabled={running}
            onClick={() =>
              setWandRequest({
                field: 'title',
                label: 'Title hint',
                currentValue: idea.titleHint ?? '',
                context: {
                  idea: idea.rawIdea,
                  genreLabel: idea.genre?.label,
                  moods: idea.moods,
                  referenceVibes: idea.referenceVibes,
                  constraints: idea.constraints,
                  realDetails: idea.realDetails,
                  voiceRegister: idea.voiceRegister,
                },
                onApplyValue: (nextVal) => onChange({ ...idea, titleHint: nextVal }),
              })
            }
          />
        </div>
        <input
          id="new-title-hint"
          value={idea.titleHint ?? ''}
          onChange={(e) => onChange({ ...idea, titleHint: e.target.value })}
          placeholder="Side Door"
          className="studio-input"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="new-vibes" className="block text-xs font-medium text-text-muted">
          Reference vibes (optional)
        </label>
        <AutoGrowTextarea
          id="new-vibes"
          minRows={2}
          value={idea.referenceVibes ?? ''}
          onChange={(e) => onChange({ ...idea, referenceVibes: e.target.value })}
          placeholder="Warm analog drums, dry close-mic vocal"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="new-constraints" className="block text-xs font-medium text-text-muted">
          Constraints (optional)
        </label>
        <AutoGrowTextarea
          id="new-constraints"
          minRows={2}
          value={idea.constraints ?? ''}
          onChange={(e) => onChange({ ...idea, constraints: e.target.value })}
          placeholder="e.g., No bridge, keep chorus to 4 lines."
        />
      </div>

      {/* Compact Vibe Vault / Clear all row */}
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setVibeVaultOpen(true)}
            className="studio-btn-outline text-xs py-2"
          >
            <Bookmark className="h-3.5 w-3.5 text-amber" />
            Vibe Vault
          </button>
          <button
            type="button"
            disabled={running}
            onClick={handleClear}
            className="studio-btn-outline text-xs py-2"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Clear all
          </button>
        </div>

        {confirmClearOpen && (
          <div
            role="alertdialog"
            aria-label="Confirm clear all"
            className="rounded-xl border border-amber/40 bg-amber/10 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <p className="text-text min-w-0 flex-1">
              {hasActiveSession
                ? 'Clear all New fields and active Session? History stays safe.'
                : 'Clear all New fields? History stays safe.'}
            </p>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="studio-btn-outline text-xs py-1 px-2.5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={performClear}
                className="rounded-lg bg-amber px-2.5 py-1 text-xs font-semibold text-ink hover:opacity-90 cursor-pointer"
              >
                Confirm clear
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Genre template + Multi-select Mood picker + Target BPM */}
      <div className="space-y-3 pt-1 border-t border-line/60">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="new-genre" className="text-xs font-medium text-text-muted">
              Genre template
            </label>
            {idea.genreId && (
              <button
                type="button"
                onClick={() => void toggleFavoriteGenre(idea.genreId!)}
                aria-label={
                  favGenreSet.has(idea.genreId)
                    ? 'Unstar genre template'
                    : 'Star genre template'
                }
                className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-amber cursor-pointer"
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    favGenreSet.has(idea.genreId) ? 'fill-amber text-amber' : ''
                  }`}
                />
                {favGenreSet.has(idea.genreId) ? 'Starred' : 'Star'}
              </button>
            )}
          </div>
          <select
            id="new-genre"
            value={idea.genreId ?? ''}
            onChange={(e) => {
              const g = sortedGenres.find((x) => x.id === e.target.value) ?? null
              onChange({ ...idea, genreId: g?.id ?? null, genre: g })
            }}
            className="studio-input"
          >
            <option value="">No specific genre</option>
            {sortedGenres.map((g) => (
              <option key={g.id} value={g.id}>
                {favGenreSet.has(g.id) ? `★ ${g.label}` : g.label}
              </option>
            ))}
          </select>
        </div>

        {/* Compact multi-select Mood dropdown/picker */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-text-muted">Mood</span>
          <button
            type="button"
            aria-expanded={moodPickerOpen}
            aria-label="Mood selector"
            onClick={() => setMoodPickerOpen((v) => !v)}
            className="studio-input flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <span className={selectedMoods.length > 0 ? 'text-text truncate' : 'text-text-muted'}>
              {selectedMoods.length > 0
                ? `${selectedMoods.length} selected: ${selectedMoods.join(', ')}`
                : 'Select moods…'}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-text-muted transition-transform ${
                moodPickerOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {selectedMoods.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selectedMoods.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  onClick={() => toggleMood(mood)}
                  className="inline-flex items-center gap-1 rounded-full border border-amber/60 bg-amber/15 px-2.5 py-0.5 text-xs text-amber font-medium cursor-pointer"
                >
                  {mood}
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}

          {moodPickerOpen && (
            <div
              role="listbox"
              aria-label="Mood options"
              aria-multiselectable="true"
              className="rounded-xl border border-line bg-ink-elevated p-2 max-h-56 overflow-y-auto grid grid-cols-2 gap-1"
            >
              {sortedMoods.map((mood) => {
                const active = selectedMoods.includes(mood)
                const starred = favMoodSet.has(mood)
                return (
                  <div
                    key={mood}
                    className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition-colors ${
                      active
                        ? 'bg-amber/15 text-amber border border-amber/40'
                        : 'text-text hover:bg-ink-soft border border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => toggleMood(mood)}
                      className="flex-1 text-left truncate cursor-pointer"
                    >
                      {mood}
                    </button>
                    <button
                      type="button"
                      aria-label={starred ? `Unstar ${mood}` : `Star ${mood}`}
                      onClick={() => void toggleFavoriteMood(mood)}
                      className="ml-1 shrink-0 text-text-muted hover:text-amber cursor-pointer"
                    >
                      <Star
                        className={`h-3 w-3 ${starred ? 'fill-amber text-amber' : ''}`}
                      />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="space-y-1.5 max-w-[240px]">
          <label htmlFor="new-bpm" className="block text-xs font-medium text-text-muted">
            Target BPM (optional)
          </label>
          <input
            id="new-bpm"
            type="number"
            inputMode="numeric"
            min={40}
            max={220}
            value={idea.targetBpm ?? ''}
            onChange={(e) => {
              const val = e.target.value.trim()
              onChange({ ...idea, targetBpm: val ? Number(val) : null })
            }}
            placeholder="96"
            className="studio-input"
          />
          {cadenceHintChip && (
            <p
              data-testid="new-cadence-hint"
              className="text-[11px] font-mono text-mint leading-snug"
            >
              {cadenceHintChip}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-text-muted">Voice &amp; phrasing</span>
          <div
            role="radiogroup"
            aria-label="Voice & phrasing"
            className="flex flex-wrap gap-1.5"
          >
            {VOICE_REGISTER_OPTIONS.map((opt) => {
              const active = normalizeVoiceRegister(idea.voiceRegister) === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={opt.shortHint}
                  onClick={() => onChange({ ...idea, voiceRegister: opt.id })}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-amber bg-amber/15 text-amber'
                      : 'border-line bg-ink-soft text-text-muted hover:text-text hover:border-amber/60'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
          <p className="text-[11px] text-text-muted leading-relaxed">
            {getVoiceRegisterOption(idea.voiceRegister).shortHint}
          </p>
        </div>
      </div>

      {/* Collapsible Inspiration DNA (last section at bottom of New tab) */}
      <CollapsibleSection
        icon={<Dna className="h-4 w-4 text-mint" />}
        title={<span className="text-sm font-semibold text-text">Inspiration DNA</span>}
        badge={
          hasDnaPreview ? (
            <span className="rounded-full border border-mint/40 bg-mint/10 px-2 py-0.5 text-[10px] font-mono text-mint">
              Ready
            </span>
          ) : undefined
        }
        actions={
          <GlossaryButton
            label="Musical Terms Glossary"
            onClick={() => openGlossaryForTerm('')}
          />
        }
        toggleLabel="Toggle Inspiration DNA section"
        contentClassName="mt-3 space-y-3"
      >
        <p className="text-[11px] text-text-muted leading-relaxed">
          Match the tempo, mood, and phrasing of a reference song—without copying its lyrics.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label htmlFor="new-insp-artist" className="block text-[11px] font-medium text-text-muted">
              Artist / group
            </label>
            <input
              id="new-insp-artist"
              value={dnaArtist}
              onChange={(e) => updateInspirationField({ artist: e.target.value })}
              placeholder="e.g., Phoebe Bridgers"
              className="studio-input text-xs"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="new-insp-song" className="block text-[11px] font-medium text-text-muted">
              Song title
            </label>
            <input
              id="new-insp-song"
              value={dnaSong}
              onChange={(e) => updateInspirationField({ songTitle: e.target.value })}
              placeholder="e.g., Motion Sickness"
              className="studio-input text-xs"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="new-insp-excerpt" className="block text-[11px] font-medium text-text-muted">
            Lyrics excerpt you own/paste
          </label>
          <AutoGrowTextarea
            id="new-insp-excerpt"
            minRows={2}
            value={dnaExcerpt}
            onChange={(e) => updateInspirationField({ pastedExcerpt: e.target.value })}
            placeholder="Optional short excerpt to study phrasing and rhythm (never reused)."
            className="text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onExtractDna && (
            <button
              type="button"
              disabled={!canAnalyzeDna}
              onClick={() => void handleAnalyzeDna()}
              className="studio-btn-outline text-xs py-1.5 px-3"
            >
              {dnaBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-mint" />
              ) : (
                <Dna className="h-3.5 w-3.5 text-mint" />
              )}
              Extract DNA
            </button>
          )}
          {dna && !hasDnaPreview && (
            <button
              type="button"
              onClick={() => {
                setDnaError(null)
                onChange({ ...idea, inspiration: null })
              }}
              className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text cursor-pointer"
            >
              <X className="h-3 w-3" />
              Clear DNA
            </button>
          )}
        </div>

        {dnaError && (
          <p role="alert" className="text-[11px] text-danger">
            {dnaError}
          </p>
        )}

        {dnaSaveNotice && (
          <p role="status" className="text-[11px] text-mint">
            {dnaSaveNotice}
          </p>
        )}

        {hasDnaPreview && (
          <div
            data-testid="dna-preview-card"
            className="rounded-lg border border-mint/30 bg-ink-soft p-3 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                {dnaPreviewLine ? (
                  <p className="font-mono text-[11px] font-medium text-mint">
                    {dnaPreviewLine}
                  </p>
                ) : (
                  <p className="font-medium text-text">DNA extracted</p>
                )}
                {dnaPhrasingNote && dnaCadenceNotes.length === 0 && (
                  <p className="text-[11px] text-text-muted mt-0.5 truncate">
                    Phrasing: {dnaPhrasingNote}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {detectedDnaBpm !== null && (
                  <button
                    type="button"
                    onClick={() => onChange({ ...idea, targetBpm: detectedDnaBpm })}
                    className="rounded-full border border-amber/60 bg-amber/15 px-2.5 py-1 text-[11px] font-medium text-amber hover:bg-amber/25 transition-colors cursor-pointer"
                  >
                    Use BPM
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveDnaToVibeVault()}
                  className="inline-flex items-center gap-1 rounded-full border border-mint/50 bg-mint/10 px-2.5 py-1 text-[11px] font-medium text-mint hover:bg-mint/20 transition-colors cursor-pointer"
                >
                  <BookmarkPlus className="h-3 w-3" />
                  Save to Vibe Vault
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDnaError(null)
                    setDnaSaveNotice(null)
                    setSelectedDnaTag(null)
                    onChange({ ...idea, inspiration: null })
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-ink-elevated px-2.5 py-1 text-[11px] text-text-muted hover:text-text cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  Clear DNA
                </button>
              </div>
            </div>

            {/* Borrow What? 4 layer toggle chips */}
            <div className="space-y-1.5 pt-1 border-t border-line/60">
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                Borrow what?
              </span>
              <div
                role="group"
                aria-label="Borrow DNA layers"
                className="flex flex-wrap gap-1.5"
              >
                {(
                  [
                    { key: 'vocals', label: 'Vocals', available: dnaLayers.vocals },
                    {
                      key: 'soundGroove',
                      label: 'Sound & groove',
                      available: dnaLayers.soundGroove,
                    },
                    { key: 'tempoBpm', label: 'Tempo / BPM', available: dnaLayers.tempoBpm },
                    {
                      key: 'lyricCadence',
                      label: 'Lyric cadence',
                      available: dnaLayers.lyricCadence,
                    },
                  ] as const
                ).map((item) => {
                  const checked = dnaBorrow[item.key] && item.available
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={checked}
                      disabled={!item.available}
                      onClick={() => toggleDnaBorrow(item.key)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        checked
                          ? 'border-mint bg-mint/15 text-mint'
                          : 'border-line bg-ink-elevated text-text-muted hover:text-text'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3 shrink-0" />}
                      <span>{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {dna?.summary && (
              <p className="text-[11px] text-text leading-relaxed">{dna.summary}</p>
            )}

            {/* Clickable extracted Vocals tags */}
            {dnaVocalTags.length > 0 && (
              <div className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                  Vocals (tap to define)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {dnaVocalTags.map((tag) => {
                    const active = selectedDnaTag === tag
                    return (
                      <button
                        key={`v-${tag}`}
                        type="button"
                        aria-expanded={active}
                        onClick={() => handleSelectDnaTag(tag)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors cursor-pointer ${
                          active
                            ? 'border-amber bg-amber/20 text-amber font-medium'
                            : 'border-amber/40 bg-amber/10 text-text hover:border-amber'
                        }`}
                      >
                        {tag}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Clickable extracted Sound & groove tags */}
            {dnaSoundGrooveTags.length > 0 && (
              <div className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                  Sound & groove (tap to define)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {dnaSoundGrooveTags.map((tag) => {
                    const active = selectedDnaTag === tag
                    return (
                      <button
                        key={`s-${tag}`}
                        type="button"
                        aria-expanded={active}
                        onClick={() => handleSelectDnaTag(tag)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors cursor-pointer ${
                          active
                            ? 'border-mint bg-mint/20 text-mint font-medium'
                            : 'border-mint/35 bg-ink-elevated text-text hover:border-mint'
                        }`}
                      >
                        {tag}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Inline tap-to-define popover */}
            {selectedDnaTag && (() => {
              const localEntry = findGlossaryEntry(selectedDnaTag)
              const tagKey = selectedDnaTag.trim().toLowerCase()
              const aiInfo = tagAiResult[tagKey] ?? getCachedGlossaryExplanation(selectedDnaTag)
              return (
                <div
                  role="region"
                  aria-label={`Definition for ${selectedDnaTag}`}
                  data-testid="dna-tag-popover"
                  className="rounded-lg border border-amber/40 bg-ink-elevated p-2.5 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold text-amber">{selectedDnaTag}</span>
                      {localEntry && (
                        <span className="ml-1.5 rounded-full border border-line bg-ink-soft px-1.5 py-0.5 text-[10px] text-text-muted">
                          {localEntry.category}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label="Close definition"
                      onClick={() => setSelectedDnaTag(null)}
                      className="text-text-muted hover:text-text cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {localEntry ? (
                    <div className="space-y-0.5">
                      <p className="text-[11px] text-text leading-relaxed">{localEntry.meaning}</p>
                      <p className="text-[11px] text-mint">Vibe: {localEntry.vibeCue}</p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-text-muted">
                      No exact local match yet — tap Explain deeper with AI for a plain-English breakdown.
                    </p>
                  )}

                  {aiInfo && (
                    <div className="rounded-md border border-mint/30 bg-ink-soft p-2 space-y-1 text-[11px]">
                      <p className="text-text leading-relaxed">{aiInfo.deeperExplanation}</p>
                      {aiInfo.examples.length > 0 && (
                        <p className="text-text-muted">
                          <span className="text-mint font-medium">Examples:</span>{' '}
                          {aiInfo.examples.join(' · ')}
                        </p>
                      )}
                    </div>
                  )}

                  {tagAiError && (
                    <p role="alert" className="text-[11px] text-danger">
                      {tagAiError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={tagAiLoading}
                      onClick={() => void handleExplainDnaTag(selectedDnaTag)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-amber hover:underline cursor-pointer disabled:opacity-60"
                    >
                      {tagAiLoading ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      {aiInfo ? 'Explain deeper with AI (cached)' : 'Explain deeper with AI'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openGlossaryForTerm(selectedDnaTag)}
                      className="inline-flex items-center gap-1 text-[11px] text-mint hover:underline cursor-pointer"
                    >
                      Open in Glossary
                    </button>
                  </div>
                </div>
              )
            })()}

            {dnaCadenceNotes.length > 0 && (
              <div className="space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                  Lyric cadence
                </span>
                <ul className="list-disc list-inside text-[11px] text-text-muted space-y-0.5">
                  {dnaCadenceNotes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </CollapsibleSection>

      <GlossarySheet
        open={glossaryOpen}
        initialQuery={glossaryQuery}
        onClose={() => setGlossaryOpen(false)}
        service={resolvedGlossaryService}
        onAddTerm={(term) =>
          onChange({
            ...idea,
            referenceVibes: appendStyleTerm(idea.referenceVibes ?? '', term),
          })
        }
      />

      <VibeVaultSheet
        open={vibeVaultOpen}
        onClose={() => setVibeVaultOpen(false)}
        onSelect={handleApplyVibe}
        currentSeed={{
          styleSeed: idea.referenceVibes,
          genreId: idea.genreId,
          moods: idea.moods,
          voiceRegister: idea.voiceRegister,
        }}
      />

      <FieldWandSheet
        request={wandRequest}
        onClose={() => setWandRequest(null)}
        onProposeChange={handlePropose}
      />

      {!onProposeChange && (
        <ReviewChangesSheet
          change={localPendingChange}
          onAccept={(accepted) => {
            accepted.onApply?.(accepted)
            setLocalPendingChange(null)
          }}
          onReject={() => setLocalPendingChange(null)}
        />
      )}
    </div>
  )
}

interface RescueIntakeProps {
  idea: SongIdea
  onChange: (next: SongIdea) => void
  onSubmit: () => void
  onOpenInSession?: () => void
  onProposeChange?: (change: PendingSongChange) => void
  running: boolean
}

export function RescueIntake({
  idea,
  onChange,
  onSubmit,
  onOpenInSession,
  onProposeChange,
  running,
}: RescueIntakeProps) {
  const [wandRequest, setWandRequest] = useState<FieldWandRequest | null>(null)
  const [localPendingChange, setLocalPendingChange] = useState<PendingSongChange | null>(null)
  const [glossaryOpen, setGlossaryOpen] = useState(false)

  const handlePropose = (change: PendingSongChange) => {
    if (onProposeChange) {
      onProposeChange(change)
      return
    }
    setLocalPendingChange(change)
  }

  const rescue: LyricRescueInput = idea.rescue ?? {
    title: '',
    lyrics: '',
    stylePrompt: '',
    excludeStyles: '',
    originalIdea: '',
    creatorNotes: '',
    targetBpm: null,
    preserveStructureStrictly: true,
    tightenVerseLength: false,
    rewriteChorus: false,
    punchUpRhymes: true,
    cutCliches: true,
    remasterStyle: true,
  }

  const wandIdeaContext =
    [
      rescue.originalIdea?.trim()
        ? `Original song idea / intent:\n${rescue.originalIdea.trim()}`
        : '',
      rescue.creatorNotes?.trim()
        ? `Rescue notes / what to fix:\n${rescue.creatorNotes.trim()}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n') || undefined

  const activePreset = matchRescuePreset(rescue)
  const rescueCadenceHint = useMemo(
    () => formatCadenceHintChip(resolveCadenceBudgetForRescue(rescue, idea.targetBpm)),
    [rescue, idea.targetBpm],
  )

  function updateRescue(patch: Partial<LyricRescueInput>) {
    const nextRescue: LyricRescueInput = { ...rescue, ...patch }
    onChange({
      ...idea,
      mode: 'rescue',
      rawIdea:
        nextRescue.originalIdea ||
        nextRescue.creatorNotes ||
        nextRescue.title ||
        idea.rawIdea ||
        'Lyric Rescue',
      rescue: nextRescue,
    })
  }

  function appendIntentStarter(starter: string) {
    const current = (rescue.creatorNotes ?? '').trim()
    if (!current) {
      updateRescue({ creatorNotes: starter })
      return
    }
    if (current.toLowerCase().includes(starter.toLowerCase())) return
    const sep = /[.!?]$/.test(current) ? ' ' : '. '
    updateRescue({ creatorNotes: `${current}${sep}${starter}` })
  }

  const lyricsLen = rescue.lyrics.trim().length
  const canSubmit = lyricsLen >= 40
  const canOpenInSession =
    lyricsLen > 0 || (rescue.stylePrompt ?? '').trim().length > 0

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted leading-relaxed">
        Paste existing Suno lyrics to diagnose clichés, tighten phrasing, and remaster the style
        prompt.
      </p>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="rescue-title" className="block text-xs font-medium text-text-muted">
            Title (optional)
          </label>
          <WandButton
            label="Rescue title"
            disabled={running}
            onClick={() =>
              setWandRequest({
                field: 'title',
                label: 'Rescue Title',
                currentValue: rescue.title ?? '',
                context: {
                  lyrics: rescue.lyrics,
                  stylePrompt: rescue.stylePrompt,
                  excludeStyles: rescue.excludeStyles,
                  idea: wandIdeaContext,
                  targetBpm: rescue.targetBpm ?? idea.targetBpm,
                },
                onApplyValue: (nextVal) => updateRescue({ title: nextVal }),
              })
            }
          />
        </div>
        <input
          id="rescue-title"
          value={rescue.title ?? ''}
          onChange={(e) => updateRescue({ title: e.target.value })}
          placeholder="Old Coat"
          className="studio-input"
        />
      </div>

      {/* Rescue controls with mode preset pills + amber toggle switches */}
      <CollapsibleSection
        title={
          <span className="text-xs font-semibold text-text-muted uppercase tracking-wider">
            Rescue controls
          </span>
        }
        toggleLabel="Toggle Rescue controls section"
        contentClassName="mt-2.5 space-y-2"
      >
        <div
          role="group"
          aria-label="Rescue mode presets"
          className="grid grid-cols-3 gap-1.5 pb-1"
        >
          {RESCUE_MODE_PRESETS.map((preset) => {
            const isActive = activePreset === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isActive}
                title={preset.description}
                onClick={() => updateRescue({ ...preset.flags })}
                className={`rounded-full border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                  isActive
                    ? 'border-amber bg-amber text-ink font-semibold'
                    : 'border-line bg-ink-soft text-text-muted hover:text-text hover:border-amber/60'
                }`}
              >
                {preset.label}
              </button>
            )
          })}
        </div>
        <div>
          <AmberSwitchRow
            id="rescue-preserve-structure"
            checked={rescue.preserveStructureStrictly ?? true}
            title="Preserve structure"
            subtitle="Keep existing section tags and line counts intact"
            onToggle={(v) => updateRescue({ preserveStructureStrictly: v })}
          />
          <AmberSwitchRow
            id="rescue-tighten-verse"
            checked={rescue.tightenVerseLength ?? false}
            title="Tighten verse length"
            subtitle="Trim dense verses toward ~6–8 syllables per line"
            onToggle={(v) => updateRescue({ tightenVerseLength: v })}
          />
          <AmberSwitchRow
            id="rescue-rewrite-chorus"
            checked={rescue.rewriteChorus ?? false}
            title="Rewrite chorus"
            subtitle="Replace the chorus with a sharper, concrete hook"
            onToggle={(v) => updateRescue({ rewriteChorus: v })}
          />
          <AmberSwitchRow
            id="rescue-punch-up-rhymes"
            checked={rescue.punchUpRhymes ?? true}
            title="Punch up rhymes"
            subtitle="Upgrade weak or unrhymed pairs to natural end rhymes"
            onToggle={(v) => updateRescue({ punchUpRhymes: v })}
          />
          <AmberSwitchRow
            id="rescue-cut-cliches"
            checked={rescue.cutCliches ?? true}
            title="Cut clichés / AI-slop"
            subtitle="Strip generic filler, neon tropes, and prop inventories"
            onToggle={(v) => updateRescue({ cutCliches: v })}
          />
          <AmberSwitchRow
            id="rescue-remaster-style"
            checked={rescue.remasterStyle ?? true}
            title="Remaster Style"
            subtitle="When off, leave your pasted Style prompt untouched"
            onToggle={(v) => updateRescue({ remasterStyle: v })}
          />
        </div>
      </CollapsibleSection>

      <div className="space-y-1.5">
        <label htmlFor="rescue-original-idea" className="block text-xs font-medium text-text">
          Original song idea / intent
        </label>
        <AutoGrowTextarea
          id="rescue-original-idea"
          minRows={2}
          value={rescue.originalIdea ?? ''}
          onChange={(e) => updateRescue({ originalIdea: e.target.value })}
          placeholder="What was this song originally about? Story, POV, tone, or the original prompt you gave Suno..."
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="rescue-notes" className="block text-xs font-medium text-text">
          Rescue notes / what to fix
        </label>
        <AutoGrowTextarea
          id="rescue-notes"
          minRows={2}
          value={rescue.creatorNotes ?? ''}
          onChange={(e) => updateRescue({ creatorNotes: e.target.value })}
          placeholder="Keep the late-night tone, cut the neon clichés, smooth out Verse 2."
        />
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {RESCUE_INTENT_STARTERS.map((starter) => (
            <button
              key={starter}
              type="button"
              onClick={() => appendIntentStarter(starter)}
              className="rounded-full border border-line bg-ink-elevated px-2.5 py-1 text-[11px] text-text-muted hover:text-text hover:border-amber/60 transition-colors cursor-pointer"
            >
              {starter}
            </button>
          ))}
        </div>
      </div>

      <CollapsibleSection
        title={<span className="text-xs font-medium text-text">Original lyrics</span>}
        toggleLabel="Toggle Original lyrics section"
        actions={
          <>
            <span className={`text-[11px] font-mono ${canSubmit ? 'text-mint' : 'text-text-muted'}`}>
              {lyricsLen}/40+ chars
            </span>
            <WandButton
              label="Original lyrics"
              disabled={running}
              onClick={() =>
                setWandRequest({
                  field: 'lyrics',
                  label: 'Original lyrics',
                  currentValue: rescue.lyrics,
                  context: {
                    title: rescue.title,
                    stylePrompt: rescue.stylePrompt,
                    excludeStyles: rescue.excludeStyles,
                    idea: wandIdeaContext,
                    targetBpm: rescue.targetBpm ?? idea.targetBpm,
                  },
                  onApplyValue: (nextVal) => updateRescue({ lyrics: nextVal }),
                })
              }
            />
          </>
        }
      >
        <AutoGrowTextarea
          id="rescue-lyrics"
          aria-label="Original lyrics"
          minRows={7}
          value={rescue.lyrics}
          onChange={(e) => updateRescue({ lyrics: e.target.value })}
          placeholder="[Verse 1]&#10;Paste your existing Suno lyrics here…"
          className="font-mono text-xs"
        />
      </CollapsibleSection>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="rescue-style" className="block text-xs font-medium text-text-muted">
              Original Style (optional)
            </label>
            <div className="flex items-center gap-1.5">
              <GlossaryButton
                label="Musical Terms Glossary for Original Style"
                onClick={() => setGlossaryOpen(true)}
              />
              <WandButton
                label="Original Style"
                disabled={running}
                onClick={() =>
                  setWandRequest({
                    field: 'style',
                    label: 'Original Style',
                    currentValue: rescue.stylePrompt ?? '',
                    context: {
                      title: rescue.title,
                      lyrics: rescue.lyrics,
                      excludeStyles: rescue.excludeStyles,
                      idea: wandIdeaContext,
                      targetBpm: rescue.targetBpm ?? idea.targetBpm,
                    },
                    onApplyValue: (nextVal) => updateRescue({ stylePrompt: nextVal }),
                  })
                }
              />
            </div>
          </div>
          <AutoGrowTextarea
            id="rescue-style"
            minRows={2}
            value={rescue.stylePrompt ?? ''}
            onChange={(e) => updateRescue({ stylePrompt: e.target.value })}
            placeholder="indie rock, dry drums, 100 BPM"
          />
          {rescueCadenceHint && (
            <p
              data-testid="rescue-cadence-hint"
              className="text-[11px] font-mono text-mint leading-snug"
            >
              {rescueCadenceHint}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="rescue-exclude" className="block text-xs font-medium text-text-muted">
              Original Exclude (optional)
            </label>
            <WandButton
              label="Original Exclude"
              disabled={running}
              onClick={() =>
                setWandRequest({
                  field: 'exclude',
                  label: 'Original Exclude',
                  currentValue: rescue.excludeStyles ?? '',
                  context: {
                    title: rescue.title,
                    lyrics: rescue.lyrics,
                    stylePrompt: rescue.stylePrompt,
                    idea: wandIdeaContext,
                  },
                  onApplyValue: (nextVal) => updateRescue({ excludeStyles: nextVal }),
                })
              }
            />
          </div>
          <AutoGrowTextarea
            id="rescue-exclude"
            minRows={2}
            value={rescue.excludeStyles ?? ''}
            onChange={(e) => updateRescue({ excludeStyles: e.target.value })}
            placeholder="metal, autotune"
          />
        </div>
      </div>

      <div className="flex flex-wrap sm:flex-nowrap items-stretch gap-2">
        <button
          type="button"
          disabled={running || !canSubmit}
          onClick={onSubmit}
          className="studio-btn-primary flex-1 py-3"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
          Rescue Lyrics
        </button>
        {onOpenInSession && (
          <button
            type="button"
            disabled={running || !canOpenInSession}
            onClick={onOpenInSession}
            className="studio-btn-outline shrink-0 py-3 px-4 text-xs whitespace-nowrap"
          >
            Open in Session
          </button>
        )}
      </div>

      <GlossarySheet
        open={glossaryOpen}
        onClose={() => setGlossaryOpen(false)}
        onAddTerm={(term) =>
          updateRescue({
            stylePrompt: appendStyleTerm(rescue.stylePrompt ?? '', term),
          })
        }
      />

      <FieldWandSheet
        request={wandRequest}
        onClose={() => setWandRequest(null)}
        onProposeChange={handlePropose}
      />

      {!onProposeChange && (
        <ReviewChangesSheet
          change={localPendingChange}
          onAccept={(accepted) => {
            accepted.onApply?.(accepted)
            setLocalPendingChange(null)
          }}
          onReject={() => setLocalPendingChange(null)}
        />
      )}
    </div>
  )
}
