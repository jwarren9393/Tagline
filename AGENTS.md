# AGENTS.md — Tagline PWA

Living document for AI agents working on this repository. **Update `AGENTS.md`, `PROJECT_REFERENCE.md`, and `README.md` at the end of every phase or meaningful change.**

## What this app is

**Tagline** is a standalone, mobile-first Progressive Web App (PWA) for Suno AI songwriting pre-production, lyric rescue, and songwriting drafts.

- **Stack:** React 19, TypeScript, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), `vite-plugin-pwa` (prompt-mode updates), Dexie (IndexedDB), React Router, Vitest + Testing Library + `fake-indexeddb`, `oxlint`.
- **Hosting & API:** Single Cloudflare Worker (`wrangler.toml`, `worker/index.ts`) serving both the built SPA static assets (`./dist/`) and Worker-first `/api/*` endpoints.
- **Persistence:** Local-first IndexedDB (`tagline_pwa`) + portable `.tagline.json` export/import & universal backup. **No cloud sync.**

## Repository rules

- **Never commit `_ref/`** (temporary reference files, gitignored until deleted in Phase 4).
- **Never commit API keys or secrets.**
- **Prompt fidelity:** Do not dilute or shorten system prompts or few-shot examples. Keep the `promptEval` regression gate green (**good fixture ≥ 85%**, **bad fixture < 65%**).
- **Always run checks before finishing a phase:**
  - `npm test`
  - `npm run lint`
  - `npm run build`
  - `npx wrangler types` whenever `wrangler.toml` bindings change.

## Phased build status

| Phase | Scope | Status |
|-------|-------|--------|
| Phase 0 | Deprecate old repo, create `Tagline` repo, PWA + Cloudflare Worker scaffold, initial live deploy | ✅ Complete |
| Phase 1 | Core craft brain (`systemPrompts`, `clicheFamilies`, `genreTemplates`, `evalFixtures`, analyzers, `promptEval`), Dexie DB + `.tagline.json` backups, NanoGPT SSE client + catalog/settings + studio theme | ✅ Complete |
| Phase 2 | Multi-pass Generate & Lyric Rescue pipeline (streaming, checkpoint/resume, split-model, line locking), post-generate tools (A/B, Judge, Refine), mobile-first UI & Results power-ups | ✅ Complete |
| Phase 3 | Worker proxy routes (`/api/dna/musicbrainz`, `/api/dna/deezer`, `/api/dna/genius`) & Inspiration DNA integration | ✅ Complete |
| Phase 4 | Songwriting Tab (auto-save drafts, flow check, rhymes, boneyard, Web Audio metronome + tap tempo, MediaRecorder voice memos), PWA polish & accessibility contrast tests, cleanup & final standalone doc scrub | ⬜ Next |

## Commands

```bash
npm run dev        # Vite dev server (http://localhost:5175)
npm test           # Vitest suite (Node + happy-dom + fake-indexeddb)
npm run lint       # oxlint
npm run build      # TypeScript project build + Vite production bundle
npm run preview    # Preview built PWA (http://localhost:4175)
npm run cf-typegen # Regenerate worker-configuration.d.ts from wrangler.toml
npm run deploy     # Build + deploy Cloudflare Worker
```
