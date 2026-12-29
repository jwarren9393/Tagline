# Tagline

**Standalone, mobile-first Progressive Web App (PWA) for Suno AI songwriting pre-production, lyric rescue, and songwriting drafts.**

Tagline turns rough song ideas into Suno-ready lyrics and front-loaded Style prompts through a multi-pass songwriting workflow, rescues weak or cliché-heavy lyrics while preserving structure and intent, and gives songwriters a local-first mobile studio with contextual AI editing wands, auto-saved drafts, Flow Check, Rhyme Helper, Boneyard scratchpad, Web Audio metronome, and voice memos.

## Features

- **New Song, Voice Register, Real Details & Inspiration DNA:** Multi-pass generation (`inspiration` → `scenes` → `arc` → `draft` → `cliche` → `optimize` → `style`) with streaming progress, checkpoint/resume, Split-Model routing (with a helpful fast-vs-creative model tip in Settings and a subtle `Drafting: <model>` indicator near `Generate`), compact top-right square amber **Generate** icon button, optional **`Real details / lines to weave in`** anchor field (weaving in real memories, timeframes, and verbatim protected quoted lines), 6-mode **`Voice & phrasing`** register selector (`Auto`, `Raw conversational`, `Southern / soulful / colloquial`, `Blunt / street-level`, `Plainspoken storyteller`, `Restrained poetic`), deterministic **Tempo & Syllable-Budget Awareness** (resolving effective BPM across `Target BPM`, borrowed DNA BPM, and style text to give slow ballads breathable `5–8` syl/line phrasing, pocket-aware rap exceptions, subtle UI cadence cues under `Target BPM` and `Rescue` style, and automatic overlong-line flagging across pipelines, `AI Review`, `Lyrics` wands, and `Refine whole song`), local Tier-2 AI breakup prop + `"I + verb"` chain cleanup, Vibe Vault presets (saving/restoring voice register without song-specific details), multi-select Mood picker, contextual `✨` wands on **Song idea** and **Title hint**, and a collapsible bottom **Inspiration DNA** Vocal + Sonic + Cadence translator producing strictly name-free, Suno-safe tags, **Borrow what?** layer toggles (`Vocals`, `Sound & groove`, `Tempo / BPM`, `Lyric cadence`), clickable **tap-to-define** tag chips, **`Save to Vibe Vault`**, **`Use BPM`**, and **`Clear DNA`**.
- **Musical Terms Glossary & Artist-Safe Style Wands:** 91 curated plain-English Suno terms across 5 categories (`Voice Types & Range`, `Vocal Moves & Delivery`, `Texture & Tone`, `Groove & Rhythm`, `Production & Mix`) accessible from a compact book icon button inside **Inspiration DNA** and next to Style headers on all 4 tabs (`New`, `Rescue`, `Write`, `Session`) with search, category pills, `Copy`, `+ Add` (from Style fields), **`Explain deeper with AI`** on every card, zero-hit **`Ask AI to define "<query>"`** fallback, and session caching. The **Style** `✨` wand translates plain-English artist/era references into strictly name-free, Suno-safe tags routed through `Review Changes`.
- **Lyric Rescue:** Targeted diagnosis and rewrite workflow with collapsible **Rescue controls** and **Original lyrics** sections, 3 one-tap **Rescue mode presets** (`Light polish`, `Heavy remaster`, `Vibe shift`), 6 amber toggle switches (`Preserve structure`, `Tighten verse length`, `Rewrite chorus`, `Punch up rhymes`, `Cut clichés / AI-slop`, `Remaster Style` — leaving your pasted Style prompt untouched when off), separate **`Original song idea / intent`** and **`Rescue notes / what to fix`** fields (with tappable fix starter chips), direct **Open in Session** handoff (seeding `Original paste`), and contextual `✨` wands on **Title**, **Original lyrics**, **Original Style**, and **Original Exclude**.
- **Single-Screen Session Workspace:** Clean scrollable editor ordered to match Suno top-to-bottom — compact **Session action bar** (`Refine whole song`, Undo/Redo, `Versions (N)`, `⋯ More`), collapsible **Lyrics**, **Style Prompt**, and **Exclude Styles** sections (open by default, keeping char gauges, copy buttons, sonic-only Exclude sanitization, and **`✨` Field Wands** accessible in each header), **Title** (with its `Copy` button and `✨` wand), and **AI Review**. Field wands feature an editable, scrollable `CURRENT` field sized per field type and 5 quick-direction preset chips for lyrics (including **`Humanize voice`**). Includes a single **`Refine whole song`** modal for coordinated cross-field edits, a compact `⋯ More` menu (`New blank session`, `Export .tagline.json`, `Save vibe`, mode-aware `Regenerate`/`Re-rescue` & intake edit, Session Tags, Pass notes), an interactive `Versions (N)` popover with `v1`..`vN` numbering, short changed-section diff summaries (e.g., `v2 · AI Review edits (Chorus, V2)`), compact timestamps, attached review score badges, a crisp **`Current`** badge, per-version delete, and `Keep current only` (skipping redundant pre-restore snapshots when current content is already saved), version-bound **AI Review** (human-voice & anti-prop lyric critique keeping full suggestions intact, optional Style/Exclude rewrites, 3–5 clickable non-prop Title ideas, header score + version tag + timestamp, clean **`No AI Review for vX yet`** state with **`Run AI Review`** on newly accepted/unreviewed versions, `sourceReviewId` tracking so applied reviews stay stamped on their own version, and a deduplicated collapsible **`Past reviews (N)`** accordion labeled `score · version · timestamp`), and a universal **Accept / Reject** multi-field `Review Changes` sheet featuring a songwriter-friendly **`By section | Full lyrics`** lyrics diff so nothing is silently overwritten.
- **Songwriting Studio (`Write`):** Hand-written drafts auto-saved to IndexedDB, contextual `✨` wands on **Working title**, **Target genre / mood**, and **Lyrics**, one-tap Suno structure tags, Flow Check (syllables, outliers, cliché alerts), Rhyme Helper (explicit **Find** / **Enter** lookup backed by NanoGPT `fastModel` when a key is saved with `/api/rhymes` Datamuse fallback, one-tap word replacement & local syllable-grouped synonyms), Boneyard scratchpad, sample-accurate Web Audio metronome with Tap Tempo, local `MediaRecorder` voice memos, draft delete confirmation, live `Boneyard (N)` / `Memos (N)` count badges, and one-tap **Send to Lyric Rescue** / **Open in Session**.
- **Local-First & Offline-Ready:** All sessions, drafts, voice memos, and API keys stay in IndexedDB (`tagline_pwa`) with portable `.tagline.json` backups, synchronous `localStorage` workspace restoration (active tab, `New`/`Rescue` drafts, active `Write` draft, and saved/blank `Session` state — flushed immediately on backgrounding and before PWA `Restart now`), full blank-slate **`Clear all`** on `New` (flushing & detaching the active `Session` while keeping History safe), lossless seed restoration (**`Load seed`** on generated **History** cards and **`Edit as new idea`** in Session restore every field including `realDetails`, `voiceRegister`, `targetBpm`, and name-free DNA + Borrow toggles), clean new-run session handling (starting a fresh `Generate` from `New` saves the prior session to History and hides stale content behind the live progress card), scannable **History** A/B comparison cards (date + time timestamps, lyric snippet previews skipping `[Section]` headers, model short-name / mode / BPM / version-count pills, and clearly labeled `Ready %` + optional `Review` score badges), color-coded model **Uptime badges** (`100% up`, `85% up`, `0% down`) in `Browse Models` and `API & connection`, automatic in-place PWA update checks (plus a manual **Check for updates** button in Settings), a live **Storage protection** card in `Settings → App & storage` (`Persistent` / `Best-effort` status, usage/quota estimate, and **Request persistent storage**), prompt-mode updates, install prompt capture, persistent storage nudge, and bundled offline typography. No cloud sync.

## Architecture

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, `vite-plugin-pwa` (prompt-mode updates), React Router
- **Local Storage:** IndexedDB via Dexie (`tagline_pwa`) with portable `.tagline.json` export/import & universal backup
- **Hosting & API Proxy:** Single Cloudflare Worker (`worker/index.ts`) serving both the SPA static assets and `/api/*` routes (`/api/health`, `/api/rhymes`, `/api/dna/*`, `/api/nanogpt/*`)
- **Testing & Linting:** Vitest, Testing Library, `happy-dom`, `fake-indexeddb`, `oxlint`

## Development

```bash
npm install
npm run dev        # Start Vite dev server on http://localhost:5175
npm test           # Run unit, contrast, Dexie, Worker, and UI tests
npm run lint       # Run oxlint
npm run build      # Type-check and build production PWA bundle
npm run preview    # Preview production bundle on http://localhost:4175
npm run deploy     # Build and deploy Cloudflare Worker
```

## Keyboard Shortcuts

- `Alt+1` — New Song
- `Alt+2` — Lyric Rescue
- `Alt+3` — Songwriting Studio
- `Alt+4` — Session
- `m` — Toggle metronome in Songwriting Studio (when not typing in a field)

## Documentation

- [`PROJECT_REFERENCE.md`](PROJECT_REFERENCE.md) — Architecture, data model, Worker routes, and technical details
- [`AGENTS.md`](AGENTS.md) — Agent workflow, conventions, and commands
