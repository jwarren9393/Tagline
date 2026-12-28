# AGENTS.md — Tagline PWA

Living document for AI agents working on this repository. **Update `AGENTS.md`, `PROJECT_REFERENCE.md`, and `README.md` whenever architecture or behavior changes meaningfully.**

## What this app is

**Tagline** is a standalone, mobile-first Progressive Web App (PWA) for Suno AI songwriting pre-production, lyric rescue, and songwriting drafts.

- **Stack:** React 19, TypeScript, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), `vite-plugin-pwa` (prompt-mode updates), Dexie (IndexedDB), React Router, Vitest + Testing Library + `fake-indexeddb`, `oxlint`.
- **Hosting & API:** Single Cloudflare Worker (`wrangler.toml`, `worker/index.ts`) serving both the built SPA static assets (`./dist/`) and Worker-first `/api/*` endpoints.
- **Persistence:** Local-first IndexedDB (`tagline_pwa`) + portable `.tagline.json` export/import & universal backup. **No cloud sync.**

## Repository rules

- **Never commit API keys or secrets.**
- **Prompt fidelity:** Do not dilute or shorten system prompts or few-shot examples. Keep the `promptEval` regression gate green (**good fixture ≥ 85%**, **bad fixture < 65%**).
- **Accessibility:** Keep `src/themeContrast.test.ts` green (**≥ 4.5:1** contrast for theme token pairs in `src/index.css`).
- **Always run checks before finishing changes:**
  - `npm test`
  - `npm run lint`
  - `npm run build`
  - `npm run cf-typegen` whenever `wrangler.toml` bindings change.

## Release status

| Phase | Scope | Status |
|-------|-------|--------|
| Phase 0 | Repository scaffold, PWA manifest & service worker, Cloudflare Worker with static assets and `/api/health` | ✅ Complete |
| Phase 1 | Core craft engine (`systemPrompts`, `clicheFamilies`, `genreTemplates`, `evalFixtures`, analyzers, `promptEval`), Dexie DB + `.tagline.json` backups, NanoGPT SSE client + catalog/settings + studio theme | ✅ Complete |
| Phase 2 | Multi-pass Generate & Lyric Rescue pipeline (streaming, checkpoint/resume, Split-Model routing, line locking), post-generate tools (A/B, Judge, Refine), mobile-first UI & Results power-ups | ✅ Complete |
| Phase 3 | Worker proxy routes (`/api/dna/musicbrainz`, `/api/dna/deezer`, `/api/dna/genius`) & Inspiration DNA integration | ✅ Complete |
| Phase 4 | Songwriting Studio (auto-save drafts, Flow Check, Rhyme Helper, Boneyard, Web Audio metronome + tap tempo, MediaRecorder voice memos), PWA polish (`UpdateBanner`, install capture, `StorageNudge`, Error Boundaries, keyboard shortcuts), WCAG contrast tests & standalone docs | ✅ Complete |
| Polish | Compact mobile-first header & mint pill nav (`New | Rescue | Write | Session`), Vibe Vault sheet, multi-select Mood picker, Songwriting modal toolbar + Rescue handoff, Settings Hub + `/settings/api` screen | ✅ Complete |
| Session Overhaul | 2-tab Session (`Lyrics & Style | Refine Chat`), `⋯ More` menu, unified collapsible `AI Review`, universal Accept/Reject `ReviewChangesSheet`, ad-lib-safe `SyllableAnalyzer`, auto-deduping `Versions (N)` popover with delete & `Keep current only` | ✅ Complete |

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
