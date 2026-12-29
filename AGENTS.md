# AGENTS.md — Tagline PWA

Living document for AI agents working on this repository. **Update `AGENTS.md`, `PROJECT_REFERENCE.md`, and `README.md` whenever architecture or behavior changes meaningfully.**

## What this app is

**Tagline** is a standalone, mobile-first Progressive Web App (PWA) for Suno AI songwriting pre-production, lyric rescue, and songwriting drafts.

- **Stack:** React 19, TypeScript, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), `vite-plugin-pwa` (prompt-mode updates), Dexie (IndexedDB), React Router, Vitest + Testing Library + `fake-indexeddb`, `oxlint`.
- **Hosting & API:** Single Cloudflare Worker (`wrangler.toml`, `worker/index.ts`) serving both the built SPA static assets (`./dist/`) and Worker-first `/api/*` endpoints (`/api/health`, `/api/rhymes`, `/api/dna/*`, `/api/nanogpt/*`).
- **Persistence:** Local-first IndexedDB (`tagline_pwa`) + versioned `localStorage` workspace restoration (`src/services/workspaceState.ts`) + portable `.tagline.json` export/import & universal backup. **No cloud sync.**

## Repository rules

- **Never commit API keys or secrets.**
- **Never silently overwrite user text:** Every AI wand edit, `Refine whole song` edit, section regen, `Make more specific`, and `AI Review → Apply selected (N)` action must route through `ReviewChangesSheet.tsx` for explicit **Accept / Reject**.
- **Prompt fidelity:** Do not dilute or shorten system prompts or few-shot examples. Keep the headless `src/services/promptEval.test.ts` regression gate green (**good fixture ≥ 85%**, **bad fixture < 65%**).
- **Accessibility:** Keep `src/themeContrast.test.ts` green (**≥ 4.5:1** contrast for theme token pairs in `src/index.css`).
- **Always run checks before finishing changes:**
  - `npm test`
  - `npm run lint`
  - `npm run build`
  - `npm run cf-typegen` whenever `wrangler.toml` bindings change.

## Architecture highlights

- **4-tab shell (`New | Rescue | Write | Session`):** Isolated intake states (`newIdea`, `rescueIdea`, `sessionIdea`, `activeSession`) so opening History never clobbers in-progress forms.
- **Inspiration DNA (`src/services/inspirationDnaService.ts`, `src/components/IntakeForms.tsx`):** Enriches via MusicBrainz / Deezer / optional Genius (ephemeral lyrics scrubbing — never persisted), then runs a lightweight LLM pass (`fastModel` / active model) to extract strictly **name-free, Suno-safe** `vocalTags`, `soundGrooveTags`, and `cadenceNotes` (only when an excerpt is provided) with a hard guardrail stripping artist/song names. Preview card provides 4 **"Borrow what?"** toggles (`Vocals`, `Sound & groove`, `Tempo / BPM`, `Lyric cadence`), clickable **tap-to-define** tag chips, **`Save to Vibe Vault`**, **`Use BPM`**, and **`Clear DNA`**.
- **Musical Terms Glossary (`src/data/musicGlossary.ts`, `src/services/glossaryService.ts`, `src/components/GlossarySheet.tsx`):** 91 curated Suno-useful terms across 5 categories (`Voice Types & Range`, `Vocal Moves & Delivery`, `Texture & Tone`, `Groove & Rhythm`, `Production & Mix`) with search, category pills, `Copy`, optional `+ Add` (when opened from a Style field), **`Explain deeper with AI`** on every card + zero-hit **`Ask AI to define "<query>"`** fallback, and in-memory session caching.
- **Lyric Craft, Voice Register & Real Details Anchor (`src/prompts/systemPrompts.ts`, `src/data/voiceRegisters.ts`, `src/data/clicheFamilies.ts`, `src/services/clicheDetector.ts`, `src/services/sunoLimits.ts`, `src/services/lyricPipeline.ts`):** Every lyric pass enforces spoken human voice (natural contractions, vernacular, fragments, groove-respecting 2–3× chorus hook repeats, no sanitized textbook English), bans 3+ consecutive `"I + verb"` diary narration chains (`detectConsecutiveSubjectVerbLines`), flags Tier-2 "AI breakup prop closet" staples (window glass, screen door, empty chair/porch, cold side of the bed, coffee mug/two cups, phone face-down, clenched jaw/knuckles, ghost/ruins/chapter) with a hard swap rule against replacing clichés with domestic props, and injects local detector flags into `cliche` and `optimize` passes. `New` provides an optional song-specific **`Real details / lines to weave in`** anchor field (preserving quoted lines verbatim as protected raw anchors; persisted in `workspaceState.ts` and excluded from `Vibe Vault`) and a 6-mode **`Voice & phrasing`** selector (`auto`, `conversational`, `vernacular`, `blunt`, `storyteller`, `poetic_restrained`; persisted and saved/restored with `Vibe Vault`). `sanitizeExcludeStyles` deterministically strips leaked lyric-craft terms from LLM-proposed `Exclude Styles`.
- **Contextual AI Wand (`src/components/FieldWandSheet.tsx`, `src/services/fieldWand.ts`):** Reusable `WandButton` (`✨`) attached directly to fields on all four tabs, with an editable, scrollable `CURRENT` field sized per field type (`lyrics`, `style`/`exclude`/`idea`, `title`) and 5 one-tap quick-direction preset chips in `lyrics` mode (`Humanize voice`, `More specific`, `Tighter rhymes`, `Trim length`, `Punchier chorus`). The `style` wand translates plain-English artist/era references into strictly **name-free, Suno-safe** tags inside `ReviewChangesSheet`; the `exclude` wand applies `sanitizeExcludeStyles`. Cancel discards edits without touching the underlying field.
  - `New`: Song idea (`idea`), Title hint (`title`)
  - `Rescue`: Title (`title`), Original lyrics (`lyrics`), Original Style (`style`), Original Exclude (`exclude`)
  - `Write`: Working title (`title`), Target genre / mood (`style`), Draft lyrics (`lyrics`)
  - `Session`: Title (`title`), Lyrics (`lyrics`), Style Prompt (`style`), Exclude Styles (`exclude`)
- **Single-screen Session (`src/components/ResultsWorkspace.tsx`):** Clean scrollable workspace with a compact top action bar (`Refine whole song`, Undo/Redo, `Versions (N)` popover, `⋯ More` menu) followed by Suno-matched field order: collapsible **Lyrics**, **Style Prompt**, and **Exclude Styles** (open by default via `CollapsibleSection.tsx`, keeping exact local Suno character-count gauges, `Copy`, and `✨` wands accessible in each header), **Title** (directly beneath `Exclude Styles` with its `Copy` button and `✨` wand), and **`AI Review`**. Includes the single **`Refine whole song`** modal for coordinated cross-field edits (`pipeline.refineWholeSong`) and `Versions (N)` popover (cap 20, automatic `Restored:` dedupe, `Original paste` label helper).
- **Rhyme Helper (`src/services/rhymeHelper.ts`, `worker/index.ts`, `src/screens/SongwritingScreen.tsx`):** Explicit **Find** / **Enter** submission (no mid-word request spam), NanoGPT `fastModel` lookup when an API key is configured, and hardened `/api/rhymes` Datamuse proxy fallback (clean headers, 6s timeout, 429 handling) plus local syllable-grouped synonyms and one-tap **Replace word** / **Copy**.
- **Upgraded AI Review (`src/services/llmJudge.ts`, `src/components/EvalPanel.tsx`):** Returns qualitative critique (`Strengths`, selectable `Suggestions` kept intact as JSON array elements — never split on `;` or `—`), optional `styleRewrite` / sonic-only sanitized `excludeRewrite` checkboxes, and 3–5 clickable non-prop `titleSuggestions` chips. Rubric evaluates human voice authenticity, Tier-2 breakup prop avoidance, and `"I + verb"` chains without penalizing repeating chorus hooks or conversational slant rhymes. `Apply selected (N)` skips the extra LLM call when only direct field edits are selected and routes all checked items into multi-field `ReviewChangesSheet`. Accepting AI Review edits sets `appliedAt` (displaying an amber stale banner, unchecking all boxes, and highlighting `Re-run AI Review`). Re-running AI Review archives the previous review into `session.reviewHistory` (cap 10), viewable in the collapsible **`Past reviews (N)`** accordion.
- **Multi-field `ReviewChangesSheet.tsx`:** Renders grouped per-field sections (`Title` with selectable chips, `Song Idea` via `ideaDiff`, `Lyrics` via section-by-section `By section | Full lyrics` diff with collapsed unchanged rows and clean new text + `Changes in this section`, `Style Prompt`, `Exclude Styles`). Non-session wand edits attach an `onApply` callback; session edits push the initial/unsaved prior snapshot (when needed) and the resulting snapshot under descriptive labels (`getDescriptiveVersionLabel`).

## Release status

| Phase | Scope | Status |
|-------|-------|--------|
| Phase 0 | Repository scaffold, PWA manifest & service worker, Cloudflare Worker with static assets and `/api/health` | ✅ Complete |
| Phase 1 | Core craft engine (`systemPrompts`, `clicheFamilies`, `genreTemplates`, `evalFixtures`, analyzers, headless `promptEval` gate), Dexie DB + `.tagline.json` backups, NanoGPT SSE client + catalog/settings + studio theme | ✅ Complete |
| Phase 2 | Multi-pass Generate & Lyric Rescue pipeline (streaming, checkpoint/resume, Split-Model routing), post-generate tools, mobile-first UI & version history | ✅ Complete |
| Phase 3 | Worker proxy routes (`/api/dna/musicbrainz`, `/api/dna/deezer`, `/api/dna/genius`) & Inspiration DNA integration | ✅ Complete |
| Phase 4 | Songwriting Studio (auto-save drafts, Flow Check, Datamuse `/api/rhymes` Rhyme Helper, Boneyard, Web Audio metronome + tap tempo, MediaRecorder voice memos), PWA polish, WCAG contrast tests | ✅ Complete |
| Polish | Compact mobile-first header & mint pill nav (`New | Rescue | Write | Session`), Vibe Vault sheet, multi-select Mood picker, Songwriting modal toolbar + Rescue/Session handoff, Settings Hub + `/settings/api` screen | ✅ Complete |
| Session & Blank Paste | `⋯ More` menu, unified collapsible `AI Review`, universal Accept/Reject `ReviewChangesSheet`, ad-lib-safe `SyllableAnalyzer`, auto-deduping `Versions (N)` popover, `New blank session` & direct `Original paste` flow | ✅ Complete |
| Write Tab QoL | `/api/rhymes` Datamuse proxy, one-tap Replace word, `hasAnalyzableLyrics` Flow check guard, tag strip fade/scroll buttons, draft delete confirm & live `Boneyard (N)` / `Memos (N)` badges | ✅ Complete |
| Contextual AI Wand & Single-Screen Session | Reusable `FieldWandSheet` + `fieldWand.ts` across all 4 tabs, single-screen Session w/ `Refine whole song` modal, upgraded `AI Review` (Style/Exclude rewrites + 3–5 Title chips), multi-field `ReviewChangesSheet`, living-docs sync | ✅ Complete |
| Wand UX, Session Cleanup & Rhyme Helper Fix | Editable `CURRENT` field + quick-direction chips in `FieldWandSheet`, removed Session `Make more specific`/`Regen Section`/syllable-spread pills, explicit `Find`/`Enter` Rhyme Helper w/ NanoGPT `fastModel` + hardened `/api/rhymes` fallback, living-docs sync | ✅ Complete |
| Rescue Controls Overhaul, Placeholder Cleanup & History Search Fix | 3 Rescue mode presets (`Light polish`, `Heavy remaster`, `Vibe shift`), 6 toggles (`punchUpRhymes`, `cutCliches`, `remasterStyle` wired into `lyricPipeline.ts` & `systemPrompts.ts`), intent starter chips, empty-with-placeholder blank drafts/sessions, `@layer components` CSS fix + `HistoryScreen` search icon padding | ✅ Complete |
| Split Rescue Intent Fields | Split overloaded Rescue intent box into `Original song idea / intent` (`originalIdea`) and `Rescue notes / what to fix` (`creatorNotes` with starter chips), wired both labeled sections into `formatRescuePromptBlock` & Rescue passes | ✅ Complete |
| Collapsible Sections, `New` Tab Layout & Inspiration DNA Polish | Added accessible `CollapsibleSection` (open by default) to Session (`Lyrics`, `Style Prompt`, `Exclude Styles`), Rescue (`Rescue controls`, `Original lyrics`), and New (`Inspiration DNA`); moved `Generate` to compact top-right amber square icon button; reordered `Genre template`/`Mood`/`Target BPM` above `Inspiration DNA`; added plain-English DNA subtitle, preview card w/ phrasing note, one-tap `Use BPM`, and `Clear DNA`; removed static `Inspiration DNA` card from Settings | ✅ Complete |
| Deep Inspiration DNA, Artist-Safe Style Wands & Musical Terms Glossary | Upgraded Inspiration DNA to a strictly name-free 3-layer blueprint (`vocalTags`, `soundGrooveTags`, `cadenceNotes`) w/ hard sanitization guardrail, 4 "Borrow what?" toggle chips filtering `lyricPipeline.ts`, `Save to Vibe Vault`, and tap-to-define DNA tag popovers; updated `style` wand prompt to translate artist references into name-free Suno-safe tags; added 91-term local-first `GlossarySheet` + `glossaryService` w/ `Explain deeper with AI`, zero-hit AI fallback, `+ Add`, and session cache across all 4 tabs | ✅ Complete |
| Persistent Workspace State & Live PWA Update Check | `PwaUpdateHost.tsx` captures `ServiceWorkerRegistration` and auto-checks on `visibilitychange`/`focus`/`online`/60s visible interval (15s cooldown) + manual `Check for updates` in Settings; `workspaceState.ts` persists active tab, `newIdea`, `rescueIdea`, saved/blank `Session` ref, and active `Write` draft ID w/ debounce & `hidden`/`pagehide` flush | ✅ Complete |
| Review Sheet UX, Version Labels & AI Review History | Section-by-section Lyrics diff (`By section` / `Full lyrics`, collapsed unchanged rows, clean new text + `Changes in this section`), descriptive version labels (`getDescriptiveVersionLabel`) + `Current` badge + clean restore guard (`Unsaved edits`), `AI Review` stale banner + unchecked boxes on Accept (`appliedAt`), and collapsible `Past reviews (N)` (`session.reviewHistory`, cap 10) | ✅ Complete |
| Phase A: Lyric Craft Overhaul, Voice Register, Real Details & AI Review Fixes | Optional `realDetails` anchor field (protected quoted raw lines, `workspaceState` persistence, excluded from `Vibe Vault`), 6-mode `voiceRegister` pill selector (persisted + `Vibe Vault` + all lyric passes), spoken human voice & fresh BAD/GOOD few-shot calibration, Tier-2 breakup prop closet detection + `detectConsecutiveSubjectVerbLines` fed into `cliche`/`optimize`, deterministic `sanitizeExcludeStyles`, `Humanize voice` lyrics wand chip, and fixed `AI Review` suggestion splitting (preserving `;` & `—` intact) + retrained anti-prop/voice rubric | ✅ Complete |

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
