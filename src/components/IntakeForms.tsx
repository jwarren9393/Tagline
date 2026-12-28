import { useMemo } from 'react'
import { Loader2, Sparkles, Wand2 } from 'lucide-react'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'
import { kGenreTemplates, kMoodOptions } from '@/data/genreTemplates'
import type { LyricRescueInput, SongIdea } from '@/types/tagline'

interface NewSongIntakeProps {
  idea: SongIdea
  onChange: (next: SongIdea) => void
  onSubmit: () => void
  running: boolean
}

export function NewSongIntake({ idea, onChange, onSubmit, running }: NewSongIntakeProps) {
  const selectedMoods = idea.moods ?? []
  const sortedGenres = useMemo(() => [...kGenreTemplates], [])

  function toggleMood(mood: string) {
    const next = selectedMoods.includes(mood)
      ? selectedMoods.filter((m) => m !== mood)
      : [...selectedMoods, mood]
    onChange({ ...idea, moods: next })
  }

  return (
    <section className="rounded-xl border border-line bg-ink-elevated p-4 sm:p-5 space-y-4">
      <div>
        <h2 className="font-display text-xl font-semibold text-text">New Song Idea</h2>
        <p className="text-xs text-text-muted mt-0.5">
          Multi-pass pipeline: brief → arc → draft → anti-slop → Suno optimize → style.
        </p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="new-raw-idea" className="block text-xs font-medium text-text">
          Core idea / scene / conflict
        </label>
        <AutoGrowTextarea
          id="new-raw-idea"
          minRows={3}
          value={idea.rawIdea}
          onChange={(e) => onChange({ ...idea, rawIdea: e.target.value })}
          placeholder="e.g., Waiting in a parked car outside her diner after we both said too much…"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="new-title-hint" className="block text-xs font-medium text-text-muted">
            Title hint (optional)
          </label>
          <input
            id="new-title-hint"
            value={idea.titleHint ?? ''}
            onChange={(e) => onChange({ ...idea, titleHint: e.target.value })}
            placeholder="Side Door"
            className="studio-input"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="new-genre" className="block text-xs font-medium text-text-muted">
            Genre template
          </label>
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
                {g.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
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
        </div>

        <div className="space-y-1.5">
          <label htmlFor="new-vibes" className="block text-xs font-medium text-text-muted">
            Reference vibes (optional)
          </label>
          <input
            id="new-vibes"
            value={idea.referenceVibes ?? ''}
            onChange={(e) => onChange({ ...idea, referenceVibes: e.target.value })}
            placeholder="Warm analog drums, dry close-mic vocal"
            className="studio-input"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-text-muted">Moods</span>
        <div className="flex flex-wrap gap-1.5">
          {kMoodOptions.map((mood) => {
            const active = selectedMoods.includes(mood)
            return (
              <button
                key={mood}
                type="button"
                onClick={() => toggleMood(mood)}
                className={`rounded-full px-2.5 py-1 text-xs border transition-colors cursor-pointer ${
                  active
                    ? 'border-amber bg-amber/15 text-amber font-medium'
                    : 'border-line bg-ink-soft text-text-muted hover:text-text'
                }`}
              >
                {mood}
              </button>
            )
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="new-constraints" className="block text-xs font-medium text-text-muted">
          Extra constraints (optional)
        </label>
        <AutoGrowTextarea
          id="new-constraints"
          minRows={2}
          value={idea.constraints ?? ''}
          onChange={(e) => onChange({ ...idea, constraints: e.target.value })}
          placeholder="e.g., No bridge, keep chorus to 4 lines."
        />
      </div>

      <button
        type="button"
        disabled={running || idea.rawIdea.trim().length === 0}
        onClick={onSubmit}
        className="studio-btn-primary w-full sm:w-auto"
      >
        {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        Generate Song
      </button>
    </section>
  )
}

interface RescueIntakeProps {
  idea: SongIdea
  onChange: (next: SongIdea) => void
  onSubmit: () => void
  running: boolean
}

export function RescueIntake({ idea, onChange, onSubmit, running }: RescueIntakeProps) {
  const rescue: LyricRescueInput = idea.rescue ?? {
    title: '',
    lyrics: '',
    stylePrompt: '',
    excludeStyles: '',
    creatorNotes: '',
    targetBpm: null,
    preserveStructureStrictly: true,
    tightenVerseLength: false,
    rewriteChorus: false,
  }

  function updateRescue(patch: Partial<LyricRescueInput>) {
    const nextRescue: LyricRescueInput = { ...rescue, ...patch }
    onChange({
      ...idea,
      mode: 'rescue',
      rawIdea: nextRescue.creatorNotes || nextRescue.title || idea.rawIdea || 'Lyric Rescue',
      rescue: nextRescue,
    })
  }

  const lyricsLen = rescue.lyrics.trim().length
  const canSubmit = lyricsLen >= 40

  return (
    <section className="rounded-xl border border-line bg-ink-elevated p-4 sm:p-5 space-y-4">
      <div>
        <h2 className="font-display text-xl font-semibold text-text">Lyric Rescue</h2>
        <p className="text-xs text-text-muted mt-0.5">
          Paste existing Suno lyrics to diagnose slop, rewrite with human craft, and remaster Style.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="rescue-title" className="block text-xs font-medium text-text-muted">
            Original title (optional)
          </label>
          <input
            id="rescue-title"
            value={rescue.title ?? ''}
            onChange={(e) => updateRescue({ title: e.target.value })}
            placeholder="Old Coat"
            className="studio-input"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rescue-bpm" className="block text-xs font-medium text-text-muted">
            Target BPM (optional)
          </label>
          <input
            id="rescue-bpm"
            type="number"
            inputMode="numeric"
            min={40}
            max={220}
            value={rescue.targetBpm ?? ''}
            onChange={(e) => {
              const val = e.target.value.trim()
              updateRescue({ targetBpm: val ? Number(val) : null })
            }}
            placeholder="100"
            className="studio-input"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="rescue-lyrics" className="text-xs font-medium text-text">
            Lyrics to rescue
          </label>
          <span className={`text-[11px] font-mono ${canSubmit ? 'text-mint' : 'text-text-muted'}`}>
            {lyricsLen}/40+ chars
          </span>
        </div>
        <AutoGrowTextarea
          id="rescue-lyrics"
          minRows={6}
          value={rescue.lyrics}
          onChange={(e) => updateRescue({ lyrics: e.target.value })}
          placeholder="[Verse 1]&#10;Paste your existing Suno lyrics here…"
          className="font-mono text-xs"
        />
      </div>

      <div className="space-y-2 rounded-lg border border-line bg-ink-soft p-3">
        <div className="text-xs font-semibold text-text">Rescue Constraints</div>
        <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
          <input
            type="checkbox"
            checked={rescue.preserveStructureStrictly ?? true}
            onChange={(e) => updateRescue({ preserveStructureStrictly: e.target.checked })}
            className="accent-amber"
          />
          Preserve structure strictly (keep section tags &amp; line counts)
        </label>
        <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
          <input
            type="checkbox"
            checked={rescue.tightenVerseLength ?? false}
            onChange={(e) => updateRescue({ tightenVerseLength: e.target.checked })}
            className="accent-amber"
          />
          Tighten verse length (~6–8 syllables)
        </label>
        <label className="flex items-center gap-2 text-xs text-text cursor-pointer">
          <input
            type="checkbox"
            checked={rescue.rewriteChorus ?? false}
            onChange={(e) => updateRescue({ rewriteChorus: e.target.checked })}
            className="accent-amber"
          />
          Rewrite chorus with a new concrete hook
        </label>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="rescue-notes" className="block text-xs font-medium text-text-muted">
          Creator notes / what to keep
        </label>
        <AutoGrowTextarea
          id="rescue-notes"
          minRows={2}
          value={rescue.creatorNotes ?? ''}
          onChange={(e) => updateRescue({ creatorNotes: e.target.value })}
          placeholder="Keep the late-night tone, cut the neon clichés."
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="rescue-style" className="block text-xs font-medium text-text-muted">
            Original Style prompt (optional)
          </label>
          <AutoGrowTextarea
            id="rescue-style"
            minRows={2}
            value={rescue.stylePrompt ?? ''}
            onChange={(e) => updateRescue({ stylePrompt: e.target.value })}
            placeholder="indie rock, dry drums, 100 BPM"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rescue-exclude" className="block text-xs font-medium text-text-muted">
            Original Exclude (optional)
          </label>
          <AutoGrowTextarea
            id="rescue-exclude"
            minRows={2}
            value={rescue.excludeStyles ?? ''}
            onChange={(e) => updateRescue({ excludeStyles: e.target.value })}
            placeholder="metal, autotune"
          />
        </div>
      </div>

      <button
        type="button"
        disabled={running || !canSubmit}
        onClick={onSubmit}
        className="studio-btn-primary w-full sm:w-auto"
      >
        {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
        Rescue Lyrics
      </button>
    </section>
  )
}
