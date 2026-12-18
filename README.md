# Tagline

**Expert pre-production tool for [Suno AI](https://suno.com)** (Premier / Studio).

Tagline turns a rough song idea — theme, mood, story fragments, genre preference, reference vibes — into high-quality **Suno-ready lyrics** and a clean, front-loaded **Style prompt** (plus Exclude Styles). It can also **rescue** songs that already sound good in Suno but have weak / AI lyrics. Paste the outputs into Custom Mode / Studio (or remix/cover) and get better results with less generate–wait–rewrite.

## Who it’s for

Songwriters and producers who use Suno and want lyrics that actually sing: concrete imagery, conversational language, consistent syllable counts, and proper structure tags — not AI cheese.

## Key features

- **Multi-pass generation** (not one-shot): optional Inspiration DNA → voice brief → story arc → draft → anti-slop → Suno optimize → style prompt
- **Inspiration DNA** — artist/song → MusicBrainz tags + Genius (ephemeral lyric patterns) + Deezer BPM/duration/gain → abstract formula (never a copy)
- **Lyric Rescue** — separate home mode to paste an existing Suno song (lyrics + Style + your intent) and remaster craft for remix/cover paste-back, with toggles to preserve structure, tighten verses, or rewrite the chorus
- **Songwriting Tab** — dedicated hand-writing workspace with auto-saved multi-draft notebook (`userdata/songwriting_drafts.json`), background-friendly metronome (`AudioFocus.none` so external apps keep playing) + Tap Tempo, one-tap `[Tag]` bar, live syllable/flow check, offline Tap-to-Rhyme & syllable-grouped synonym drawer, Boneyard scratchpad, quick voice memos (`userdata/songwriting_memos/`), and one-tap **Send to Lyric Rescue / New Song** with BPM carry-over
- **Live streaming** of each pass into the progress UI (SSE via NanoGPT)
- **Original prompt on results** — view/edit, regenerate from it, or start a new idea; reuse from History
- **Suno-accurate formatting**: section tags on their own lines; Style = sound only; negatives in Exclude Styles
- **Anti-slop craft** (voice + rhyme + substance) + local **prompt eval** + optional **LLM judge**
- Settings chips for lyric-friendly NanoGPT models
- **A/B test** lyric variants (standard vs voice/substance); keeps the higher eval score
- **Suno feedback loop** — note what rushed/worked after generating in Suno; feeds Refine
- **Suno Link & Take Tracker** — log generated Suno track links/takes, toggle quick issue tags (`Vocals too poppy`, `Chorus buried`, `Bridge rushed`, etc.), and send take feedback straight into Refine
- **Vibe Vault** — save reusable Style + Exclude + Inspiration DNA blueprints as named, pinnable presets and apply them to New Song or Lyric Rescue
- **Results Screen Power-Up** — in-song version history & undo/redo, before/after diff compare with section revert, per-line locking across rewrites/rescues, inline syllable counts & cliché highlights, and one-tap Copy buttons with live Suno character gauges
- **Export** — copy full pack or share `.txt` (Style + Exclude + Lyrics + original prompt)
- **History & Session tab** — auto-save, pin, search, tags, reopen into a dedicated **Session** tab (without overwriting **New song**), reuse prompt; portable `.tagline.json` import/export
- **Universal backup** — export/import one `.tagline.json` file with all settings, model selections, favorites, API key, and sessions to keep devices aligned
- **Mobile-friendly layout** — clears system nav/gesture bar; page scrolls from inside text fields
- **Genre templates**, section regen, refinement chat
- **Anima-style API & connection** — live model catalog, credits sheet, favorites, subscription toggle
- **Split-Model Mode** — optionally assign a fast/cheaper model for prep/outline/style passes while reserving your primary model for lyric drafting and rewriting
- **Cancel & Retry from Failed Pass** — stop a run mid-flight without losing completed passes, and resume directly from the stopped or failed pass
- **Secure NanoGPT API key** storage (`flutter_secure_storage`)
- **Branded launcher icon** — amber serif **T** on charcoal (Android / Windows)

## Platforms

Native Flutter app for **Windows**, **Linux**, and **Android**. No web build.

### Portable data folder

Tagline keeps its own state in a single **`userdata/`** folder (Boundless-style):

| Platform | Where |
|----------|--------|
| **Windows** | Next to `tagline.exe` → `userdata/` (zip the whole install folder and it stays self-contained) |
| **Android** | App external files → `Android/data/com.tagline.tagline/files/userdata/` when available (USB-visible). Android still needs a normal APK install — it cannot be a free-moving portable zip like Windows. |
| **Linux** | Under the app documents tree → `userdata/` |

Inside: history JSON, `vibe_vault.json`, `songwriting_drafts.json`, `songwriting_memos/`, `settings.json`, `api_key.txt`, temp export staging. **Settings → Data folder** shows the path and can copy it.

## Setup

### Prerequisites

- [Flutter](https://docs.flutter.dev/get-started/install) 3.24+ (tested on 3.47)
- A [NanoGPT](https://nano-gpt.com) account/API key (subscription recommended)
- Platform toolchains as needed (Android SDK, Linux GTK deps, Windows Visual Studio)

### Install & run

```bash
git clone https://github.com/jwarren9393/tagline.git
cd tagline
flutter pub get
```

**Linux**

```bash
flutter run -d linux
# or
flutter build linux
```

**Windows**

```bash
flutter run -d windows
# or
flutter build windows
# Release output: build/windows/x64/runner/Release/
# Copy that folder (or zip it) — userdata/ appears beside tagline.exe on first run.
```

**Android**

```bash
flutter run -d android
# or
flutter build apk --release
# Optional local signing: android/keystore/*.jks + android/key.properties (gitignored)
# Output: build/app/outputs/flutter-apk/app-release.apk
```

### First launch

1. Open **Settings** (gear icon).
2. Paste your NanoGPT API key and save (stored in `userdata/api_key.txt`).
3. Prefer **subscription endpoint** if you use a NanoGPT subscription.
4. Optional: open **Data folder** on the Settings hub to confirm/copy the portable path.
4. Pick a model ID from the NanoGPT catalog (defaults to `openai/gpt-4o`).
5. Return home, enter a song idea, optionally pick genre/moods, then **Generate**.

## Basic usage

1. Describe the song in plain language. Specific objects and scenes help.
2. Optionally load a **genre template**, moods / constraints, and **Inspiration DNA**
   (artist / song → MusicBrainz + Genius + Deezer BPM/duration, optional paste →
   abstract formula, never a copy).
3. Or switch to **Lyric Rescue**: paste an existing Suno song’s lyrics (and Style),
   add what you meant the song to be about, and remaster the craft for remix/cover paste-back.
4. Wait for the multi-pass pipeline (progress is shown per pass).
5. Copy **Lyrics** into Suno’s Lyrics field and **Style** / **Exclude Styles** into the matching fields.
6. On results, your **prompt** stays editable — regenerate from it or “Edit as new idea.”
7. Check **Prompt eval**; optionally run **LLM judge** or **A/B test**.
8. **Copy pack** / **Share** into Suno (desktop saves a `.txt`; Android opens the share sheet with the pack file). Afterward fill **Suno feedback** so Refine can target real delivery issues.
9. **Export session** / History **Import** / **Export all** move sessions as `.tagline.json` between desktop and Android (upsert by id), or use **Settings → Universal backup** to sync all settings, model selections, favorites, API key, and sessions in one file.
10. History supports search, tags, and **reuse prompt**.

## Project docs

| File | Purpose |
|------|---------|
| [AGENTS.md](AGENTS.md) | Living context for Cursor agents |
| [PROJECT_REFERENCE.md](PROJECT_REFERENCE.md) | Full reference for other AI systems |

## License

See repository for license details. Not affiliated with Suno, Inc.
