# AGENTS.md — Tagline (for Cursor agents)

Living document. **Update this whenever you make meaningful changes.**

## What this app is

Tagline is a native Flutter desktop/mobile app (Windows, Linux, Android) that turns rough song ideas into Suno-ready **lyrics** + **style prompts** via a multi-pass NanoGPT workflow. Lyric quality is the core product: **human voice + substance**, not prop inventories or classic clichés.

## Current architecture (high level)

```
lib/
  main.dart
  theme/app_theme.dart
  models/
    song_idea.dart, inspiration_dna.dart  # + AudioProfile (BPM etc.) + targetBpm
    lyric_rescue_input.dart               # paste-back remaster input + targetBpm
    songwriting_draft.dart                # Songwriting Tab draft model
    generation_result.dart
    generation_session.dart   # + tags, sunoFeedback, takes, llmJudgeNotes, AbComparison
    suno_take.dart, vibe_profile.dart
  data/
    cliche_families.dart, genre_templates.dart, eval_fixtures.dart
  prompts/system_prompts.dart # craft + judge + A/B + inspiration DNA
  services/
    app_paths.dart, portable_data_migrator.dart  # portable userdata/
    nanogpt_client.dart       # SSE streaming
    lyric_pipeline.dart       # generate + rescue + generateLyricBranch (A/B)
    inspiration_dna_service.dart
    musicbrainz_client.dart, genius_client.dart, deezer_client.dart
    track_match.dart          # strict title match (miss > wrong song)
    history_store.dart, vibe_vault_store.dart, songwriting_draft_store.dart
    metronome_service.dart, songwriting_helpers.dart, rhyme_helper.dart, voice_memo_service.dart
    prompt_eval.dart          # local harness
    llm_judge.dart            # optional LLM second opinion
    export_service.dart       # copy/share Suno pack
    syllable_analyzer.dart, cliche_detector.dart, secure_settings.dart
  providers/generation_provider.dart  # AppView: idea | rescue | songwriting | generating | results
  screens/
    home_shell.dart           # SafeArea + New song / Lyric Rescue / Songwriting / Session switcher
    idea_intake_screen.dart  # genre/mood favorite pickers + growing fields
    lyric_rescue_screen.dart # paste existing Suno lyrics/style → remaster
    songwriting_screen.dart  # dedicated lyric-writing workspace + metronome + helpers
    generating_screen.dart, results_screen.dart, history_screen.dart
    settings_hub_screen.dart, api_settings_screen.dart
  widgets/
    output_panel.dart         # growing editable fields for page scroll
    favorite_picker_field.dart
    vibe_vault_sheet.dart, suno_takes_panel.dart
    metronome_bar.dart, rhyme_drawer_sheet.dart, boneyard_sheet.dart, voice_memo_panel.dart
    pass_progress, eval_panel, feedback_panel, copy_button
```

## Feature status

| Feature | Status |
|---------|--------|
| Idea intake / multi-pass / streaming | Done |
| Expanded genre/mood catalogs + favorite dropdowns | Done |
| Settings hub + API submenu | Done |
| Inspiration DNA (MB + Genius + Deezer BPM → abstract formula) | Done |
| Lyric Rescue (paste Suno lyrics/style → craft remaster) | Done |
| SafeArea vs Android gesture/nav bar | Done |
| Growing fields so page scroll works from inside inputs | Done |
| View/edit original prompt on results; regenerate / new idea | Done |
| History reuse-prompt action | Done |
| History search + tag filter; session tags | Done |
| Export: copy pack + share sheet (`share_plus`) | Done |
| Suno feedback notes (saved + fed into Refine) | Done |
| Local prompt eval + LLM judge | Done |
| A/B lyric branch experiment (A standard / B specificity) | Done |
| Anima-style API & connection settings (catalog/credits/favorites) | Done |
| Split-Model Mode (Fast/Prep vs Primary/Writing) | Done |
| Mid-run Cancel & Retry from Failed Pass (checkpointing) | Done |
| Results Screen Power-Up (Versions/Undo, Compare, Locks, Inline Craft, Gauges) | Done |
| Vibe Vault (saved sound profiles & DNA blueprints) | Done |
| Suno Link & Take Tracker (takes, issue tags, Refine integration) | Done |
| Songwriting Tab (drafts, metronome/tap, rhymes, boneyard, memos, BPM handoff) | Done |
| Portable session import/export (`.tagline.json`) | Done |
| Share Suno pack (file-only; desktop save dialog) | Done |
| Portable userdata/ (Windows/Linux exe-dir; Android external files) | Done |
| Offline mock generation | Not started |
| iOS / macOS / web | Out of scope |

## Important constraints

- Suno Style = sound only; Exclude = negatives; Lyrics = words + `[tags]`.
- Multi-pass required; keep `prompt_eval_test` green when changing craft rules.
- Never commit API keys.
- Platforms: Windows / Linux / Android only.

## Recent decisions

- Multiline fields use `maxLines: null` so the **parent** `ScrollView` owns vertical drag (fixes phone scroll-from-field).
- `HomeShell` uses `SafeArea(bottom: true)` + nav bar `SystemUiOverlayStyle` so UI clears the system gesture bar.
- Results always show **Your prompt** with regenerate / edit-as-new.
- A/B reuses scene+arc artifacts; only re-runs draft→optimize for variants A/B; keeps higher local eval.
- Refine chat includes original prompt + Suno feedback + LLM judge notes when present.
- API settings follow Anima NanoGPT UX (not theme): live `models?detailed=true`, credits sheet (wallet + subscription usage), filters, browse sheet, favorites, separate key vs model saves. Pay-as-you-go base = `https://nano-gpt.com/api/v1`. No image-model section (Tagline does not generate images).
- Share must not pass `text` and `files` together to `share_plus` (Android freeze). Desktop uses `FilePicker.saveFile` instead of a share sheet.
- Session transfer files use envelope `{format:"tagline.session"|"tagline.history", version, session(s)}`; import upserts by id so the same file restores/updates across devices.
- Craft target is **a song with a human voice**: end rhyme (AABB/ABAB) + even meter + substance. Ban AI kitchen/recovery/bathroom-mirror pastiche, unrhymed free-verse talk, workshop-forced rhymes, pad repeats, and overlong bridges. One earned detail beats a prop dump. Scene bank is optional ammo, not a checklist. Hooks must be song-specific (no recycled demo chorus DNA).
- Inspiration DNA is **formula only**: MusicBrainz tags + Genius song match (ephemeral lyrics for analysis) + Deezer measured BPM/duration/gain + optional user paste → NanoGPT distill. Genius lyrics are never persisted into outputs/exports; never reproduce copyrighted lines. Measured audio feeds Style baseline (half-time ok for ballad/R&B). DNA feeds Generate as abstract constraints.
- Lyric Rescue is a separate home mode (`AppView.rescue`): paste existing Suno lyrics (+ optional Style/Exclude + creator intent) → diagnose → rewrite → anti-slop → optimize → style remaster. Explicit toggles on `LyricRescueInput`: `preserveStructureStrictly` (default on), `tightenVerseLength`, `rewriteChorus`. Constraints are injected into diagnose/rewrite/cliche/optimize prompts and shown as chips on results. Output is a Suno pack for remix/cover/reuse. Sessions auto-tag `rescue`.
- Generate pipeline is 6 LLM passes (no separate structure pass). Rescue is 5 passes (diagnose/rewrite/cliche/optimize/style). Local eval ignores chorus ad-lib variance, allows musical “chorus” in Style, and checks verse end-rhyme heuristically.
- Craft prompts include stronger few-shots (tight soul/scene verses + concrete choruses) and expanded AI-pastiche cliché families (phoenix stacks, workshop filler, midnight-city mood boards).
- Model shortlist (also in Settings chips): sub `deepseek/deepseek-v4-pro`, `z-ai/glm-5.3`, `meta-llama/llama-4-maverick`; PAYG quality `anthropic/claude-sonnet-5.5`, `anthropic/claude-opus-5.5`.

## Recent agent action (2026-12-18 — Phase 4)

- **Phase 4 upgrade: The Songwriting Tab.**
  - **Dedicated Tab & Drafts Notebook**: Added `AppView.songwriting`, `SongwritingDraft` (`lib/models/songwriting_draft.dart`), and `SongwritingDraftStore` (`lib/services/songwriting_draft_store.dart`) persisted under `userdata/songwriting_drafts.json` via `AppPaths` with debounced auto-save and a Drafts switcher sheet (create, switch, rename, delete) without polluting `HistoryScreen`.
  - **Background-Friendly Metronome & Tap Tempo**: Added `MetronomeController`, `WavClickGenerator`, `TapTempoCalculator`, and `AudioPlayersMetronomeBackend` (`lib/services/metronome_service.dart`) configured with `AndroidAudioFocus.none` so external apps (Suno/Spotify) keep playing, paired with `MetronomeBar` (`lib/widgets/metronome_bar.dart`).
  - **Writing & Flow Helpers**: Added one-tap `[Tag]` bar + selection/word helpers (`lib/services/songwriting_helpers.dart`), inline syllable/flow check (`SyllableAnalyzer.analyzeLines`), offline `RhymeHelper` + `RhymeDrawerSheet` (perfect/slant rhymes + syllable-grouped synonyms), `BoneyardSheet` scratchpad, and `VoiceMemoService` + `VoiceMemoPanel` storing recordings under `userdata/songwriting_memos/`.
  - **Send To Handoff + BPM Carry-Over**: Added `targetBpm` to `SongIdea` and `LyricRescueInput`, `sendDraftToRescue` / `sendDraftToNewSong` in `GenerationProvider`, BPM carry-over chips on intake screens, and `TARGET TEMPO CONSTRAINT` injection into `LyricPipeline` style passes.

## Previous agent action (2026-12-18 — Phase 3)

- **Phase 3 upgrade: Vibe Vault & Suno Link & Take Tracker.**
  - **Vibe Vault**: Added `VibeProfile` (`lib/models/vibe_profile.dart`) and `VibeVaultStore` (`lib/services/vibe_vault_store.dart`) persisted under `userdata/vibe_vault.json` via `AppPaths`, plus universal backup (`tagline.backup`) export/restore support in `ExportService`. `GenerationProvider` manages loading, pinning, deleting, searching, saving from `ResultsScreen` (`Save vibe`), and applying vibes cleanly to **New song** (`IdeaIntakeScreen`) or **Lyric Rescue** (`LyricRescueScreen`) via `VibeVaultSheet` (`lib/widgets/vibe_vault_sheet.dart`) without clobbering raw ideas or pasted lyrics.
  - **Suno Link & Take Tracker**: Added `SunoTake` / `SunoTakeStatus` (`lib/models/suno_take.dart`) and backward-compatible `takes` on `GenerationSession`. `GenerationProvider` exposes `addSunoTake`, `updateSunoTake`, `removeSunoTake`, `buildTakesFeedbackContext`, and `sendTakeFeedbackToRefine`, feeding active `needsWork` take issues and notes into `sendChat` and `makeMoreSpecific`. Added `SunoTakesPanel` (`lib/widgets/suno_takes_panel.dart`) on `ResultsScreen` with URL/label logging, status switching, quick preset issue chips, safe link copy/open, and one-tap **Send Take Feedback to Refine**.

## Previous agent action (2026-12-18 — Phase 2)

- **Phase 2 upgrade: Results Screen Power-Up.**
  - **In-Song Version History & Undo**: Added `SongVersion` (`id`, `createdAt`, `label`, `lyrics`, `stylePrompt`, `excludeStyles`, `title`) and `versions` / `currentVersionId` on `GenerationSession` (backward-compatible JSON). `GenerationProvider` snapshots initial drafts, mutations (`More specific`, `Regen [Section]`, `Rescue remaster`, `A/B`, `Regenerated`), and debounced manual edits (capped at 20 while preserving the initial and latest versions), exposing `undoVersion()`, `redoVersion()`, and `restoreVersion()`. `LyricsEditorPanel` adds Undo/Redo buttons and a Versions bottom sheet.
  - **Before-and-After Compare View**: Added `LyricDiff` + `LyricDiffView` (`lib/widgets/lyric_diff_view.dart`) supporting comparison against Original Input (rescue), Initial Draft, Previous Version, or A/B variants, with side-by-side (wide) / unified (narrow) diff highlighting, `Copy Diff`, and `Revert Section`.
  - **Line Locking**: Added `LockedLine` on `GenerationSession` and `LineLockService` (`lib/services/line_lock_service.dart`). Users can toggle per-line locks or clear locks in `Lines & Locks` mode; locked lines are injected into `cliche`, `optimize`, `rescue`, `makeMoreSpecific`, `regenerateSection`, and `sendChat` prompts and enforced by a post-pass `restoreLockedLines` guard.
  - **Live Syllable Counts & Cliché Highlights**: Added `SyllableAnalyzer.analyzeLines` (median-based section outlier detection) and `LyricsEditorPanel` inline `Lines & Locks` rows with per-line syllable pills (`8 syl`), amber outlier flags, highlighted cliché phrases + family labels, and tap-to-jump into the editor.
  - **One-Tap Copy & Live Suno Character Gauges**: Added `SunoLimits` (`lib/services/suno_limits.dart`) and live gauges on Title, Style (`1000` / `900` rail), Exclude Styles (`1000` / `900` rail), and Lyrics (`5000`), plus instant `"Copied"` state feedback in `CopyButton`.

## Previous agent action (2026-12-18 — Phase 1)

- **Phase 1 upgrade: Split-Model Mode & Cancel/Retry from Failed Pass.**
  - **Split-Model Mode**: Added `nanogpt_split_model_enabled` (`bool`, default `false`) and `nanogpt_fast_model` (`String?`) to `SecureSettings`, `SettingsProvider`, and universal backup (`tagline.backup`). Added toggle + compact Fast/Prep Model card in `ApiSettingsScreen` reusing `BrowseModelsSheet`. `LyricPipeline.generate()` routes `inspiration`/`scenes`/`arc`/`style` to `fastModel` and `draft`/`cliche`/`optimize` to `primaryModel`; `LyricPipeline.rescue()` routes `diagnose`/`style` to `fastModel` and `rewrite`/`cliche`/`optimize` to `primaryModel`. `PipelinePass.modelUsed` is shown as a badge on `PassProgressList` when split mode is enabled.
  - **Cancel & Retry from Failed Pass**: Added `PipelineCancellationToken` and `PipelineCancelledException` in `NanoGptClient` to abort active SSE/HTTP calls cleanly. Added `PassStatus.cancelled`, `onArtifacts` checkpointing, and `resumeFromPassId` + `existingArtifacts` in `LyricPipeline.generate()` and `rescue()`. `GenerationProvider` exposes `cancelGeneration()`, `retryFromFailedPass()`, `restartGeneration()`, and `backToEditorFromGenerating()`; `GeneratingScreen` shows a **Stop** button while running and **Retry from [Pass] / Start Over / Back to Editor** on stop/failure.
- **Isolated New song / Lyric Rescue / Session tabs.** Separated `_newIdea`, `_rescueIdea`, and `_sessionIdea` in `GenerationProvider` so opening a session from History never populates the `New song` or `Lyric Rescue` tabs. Added a dedicated `Session` tab to `HomeShell` (`New song | Lyric Rescue | Session`) and `Clear` buttons on both intake screens.
- **Export RenderBox fix & Universal backup.** Fixed `shareOriginFromContext` in `export_service.dart` so `SliverList` contexts don't throw `RenderSliverList is not a subtype of RenderBox?`. Added `tagline.backup` universal backup export/import in `SettingsHubScreen` (settings, model selection, favorites, API key, and all sessions).

## Previous agent action (2026-12-08)

- **Public-repo hardening.** Untracked Android release keystore + `key.properties` (kept locally outside git); removed force-track overrides from `android/.gitignore`. Scrubbed machine-specific migration notes from this file. Hardened root `.gitignore` for `.env*`, `userdata/`, backup dumps, and common tooling dirs.

## Previous agent action (2026-11-18)

- **Android release signing.** Introduced release keystore + `key.properties` so release APKs are not debug-signed; resigned APK uploaded to GitHub Release **v1.0.1**. One-time uninstall needed when updating from an older debug-signed install (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`). Signing files are **not** committed (public repo).

## Previous agent action (2026-11-13)

- **Portable userdata (Boundless-style).** Windows/Linux: `<exeDir>/userdata/`. Android: `getExternalStorageDirectory()/userdata/` (USB-visible under `Android/data/com.tagline.tagline/files/userdata`) with documents fallback. History, `settings.json`, `api_key.txt`, and export temp staging all live under that root. One-time migrator copies legacy Documents history + SharedPreferences + secure-storage key. Settings hub shows **Data folder** with copy-to-clipboard. Build **1.0.1+3**.

## Previous agent action (2026-11-09)

- Added branded launcher icon (`assets/branding/tagline_icon.png` — amber serif **T** + note on charcoal) via `flutter_launcher_icons` for Android/Windows.
- Display name capitalized to **Tagline** (Android label + Windows/Linux window titles). Build **1.0.0+2**.

## Known issues / TODOs

- Full `TaglineApp` widget tests can hang on Google Fonts — keep service tests.
- A/B does not regenerate Style (keeps current style for scoring consistency).
- Share sheet behavior varies by Android OEM.
- Deezer/Genius only attach on a real title match (miss > wrong song). Deezer BPM coverage is incomplete (bpm=0 or track absent → that source omitted; DNA stays partial).
- Lyric Rescue defaults protect structure + original chorus feel; use **Tighten verse length** / **Rewrite chorus** (or turn off **Preserve structure**) for a harder remaster.

## Release signing / phone updates

Release APKs use local `android/keystore/tagline-release.jks` + `android/key.properties` when present (both gitignored). Keep a private copy outside the repo for personal builds; without them, release falls back to debug signing. Switching from an older debug-signed install needs a one-time `adb uninstall com.tagline.tagline` (userdata under app external files is wiped with uninstall). Note: the keystore was previously published in git history — treat it as exposed for a truly public threat model and rotate if you need a fresh signing identity.

## Agent working rules

1. Update **AGENTS.md**, **README.md**, **PROJECT_REFERENCE.md** after meaningful changes.
2. Prefer prompt/pipeline quality over speculative UI.
3. No web/iOS/macOS unless requested.
4. No API keys or release keystores in git (NanoGPT key stays in `userdata/api_key.txt`; signing files stay local / off-repo).
