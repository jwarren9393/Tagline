# Tagline

**Standalone, mobile-first Progressive Web App (PWA) for Suno AI songwriting pre-production, lyric rescue, and songwriting drafts.**

Tagline turns rough song ideas into Suno-ready lyrics and front-loaded Style prompts through a multi-pass songwriting workflow, rescues weak or cliché-heavy lyrics while preserving structure and intent, and gives songwriters a local-first mobile studio with drafts, metronome, rhyme tools, and voice memos.

## Architecture

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, `vite-plugin-pwa` (prompt-mode updates), React Router
- **Local Storage:** IndexedDB via Dexie (`tagline_pwa`) with portable `.tagline.json` export/import & universal backup (no cloud sync)
- **Hosting & API Proxy:** Single Cloudflare Worker (`worker/index.ts`) serving both the SPA static assets and `/api/*` routes
- **Testing & Linting:** Vitest, Testing Library, `happy-dom`, `fake-indexeddb`, `oxlint`

## Development

```bash
npm install
npm run dev        # Start Vite dev server on http://localhost:5175
npm test           # Run unit and component tests
npm run lint       # Run oxlint
npm run build      # Type-check and build production PWA bundle
npm run preview    # Preview production bundle on http://localhost:4175
npm run deploy     # Build and deploy Cloudflare Worker
```

## Roadmap

- **Phase 0 (Complete):** Repository setup, PWA scaffold, Cloudflare Worker with static assets and `/api/health`.
- **Phase 1 (Complete):** Core lyric craft prompts & analysis engine, offline Fontsource typography, Dexie database (`tagline_pwa`) & `.tagline.json` backups, NanoGPT SSE streaming client, live model catalog/credits/runtime stats, stateless `/api/nanogpt/*` Worker proxy fallback, and dark studio Settings UI.
- **Phase 2 (Complete):** Multi-pass Generate & Lyric Rescue pipeline (streaming, checkpoint/resume, Split-Model routing, line locking), post-generate tools (`makeMoreSpecific`, `regenerateSection`, `sendChat`, `LlmJudge`, A/B test), mobile-first single-shell navigation with isolated intake states, Results power-ups (Lines & Locks, Version History/Undo/Redo, Diff View & Revert Section, EvalPanel, Suno Pack share/export), and History screen.
- **Phase 3 (Complete):** Cloudflare Worker CORS-free proxy routes (`/api/dna/musicbrainz`, `/api/dna/deezer`, `/api/dna/genius` with optional `GENIUS_API_TOKEN` secret), strict `trackMatch` Inspiration DNA clients/service (ephemeral Genius lyrics analysis only), and `NewSongIntake` + pipeline integration.
- **Phase 4 (Next):** Songwriting Tab (drafts, flow check, rhyme helper, boneyard, Web Audio metronome + tap tempo, voice memos), PWA polish, accessibility contrast tests, and final cleanup.

## Documentation

- [`PROJECT_REFERENCE.md`](PROJECT_REFERENCE.md) — Architecture, data model, Worker routes, and technical details
- [`AGENTS.md`](AGENTS.md) — Agent workflow, conventions, and commands
