# Tagline

**Standalone, mobile-first Progressive Web App (PWA) for Suno AI songwriting pre-production, lyric rescue, and songwriting drafts.**

Tagline turns rough song ideas into Suno-ready lyrics and front-loaded Style prompts through a multi-pass songwriting workflow, rescues weak or cliché-heavy lyrics while preserving structure and intent, and gives songwriters a local-first mobile studio with auto-saved drafts, Flow Check, Rhyme Helper, Boneyard scratchpad, Web Audio metronome, and voice memos.

## Features

- **New Song & Inspiration DNA:** Multi-pass generation (`inspiration` → `scenes` → `arc` → `draft` → `cliche` → `optimize` → `style`) with streaming progress, checkpoint/resume, Split-Model routing, Vibe Vault presets, multi-select Mood picker, and optional MusicBrainz/Deezer/Genius DNA enrichment.
- **Lyric Rescue:** Targeted diagnosis and rewrite workflow with toggleable constraints (strict structure, tighten verses, rewrite chorus) and one-tap handoff from Songwriting Studio.
- **2-Tab Session Workspace (`Lyrics & Style | Refine Chat`):** Editable Lyrics/Style/Exclude/Title with live local Suno character gauges and ad-lib-safe syllable-spread pills, compact `⋯ More` menu (`Export .tagline.json`, `Save vibe`, mode-aware `Regenerate`/`Re-rescue` & intake edit, Session Tags, Pass notes), interactive `Versions (N)` popover with per-version delete and `Keep current only` (plus automatic deduplication of legacy `Restored:` chains), unified collapsible **AI Review**, and a universal **Accept / Reject** Before/After Review Sheet for every AI rewrite.
- **Songwriting Studio:** Hand-written drafts auto-saved to IndexedDB, one-tap Suno structure tags, Flow Check (syllables, outliers, cliché alerts), offline Rhyme Helper & syllable-grouped synonyms, Boneyard scratchpad, sample-accurate Web Audio metronome with Tap Tempo, and local `MediaRecorder` voice memos.
- **Local-First & Offline-Ready:** All sessions, drafts, voice memos, and API keys stay in IndexedDB (`tagline_pwa`) with portable `.tagline.json` backups, prompt-mode PWA updates, install prompt capture, persistent storage nudge, and bundled offline typography. No cloud sync.

## Architecture

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, `vite-plugin-pwa` (prompt-mode updates), React Router
- **Local Storage:** IndexedDB via Dexie (`tagline_pwa`) with portable `.tagline.json` export/import & universal backup
- **Hosting & API Proxy:** Single Cloudflare Worker (`worker/index.ts`) serving both the SPA static assets and `/api/*` routes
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
