import { Route, Routes } from 'react-router'

function StudioPlaceholder() {
  return (
    <div className="min-h-dvh bg-ink text-text flex flex-col items-center justify-center px-6 py-12">
      <main className="w-full max-w-xl rounded-xl border border-line bg-ink-elevated p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <img
            src="/icons/tagline-icon-192.png"
            alt="Tagline"
            className="h-11 w-11 rounded-lg border border-line"
          />
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-text">
              Tagline
            </h1>
            <p className="text-sm text-text-muted">
              Suno AI songwriting pre-production, lyric rescue &amp; studio drafts
            </p>
          </div>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-text-muted">
          Phase 0 PWA &amp; Cloudflare Worker scaffold is live. Core craft engines, local
          IndexedDB storage, multi-pass NanoGPT pipeline, Inspiration DNA, and Songwriting Studio
          are rolling out next.
        </p>

        <div className="mt-6 flex flex-wrap gap-2 text-xs font-medium">
          <span className="rounded-md border border-line bg-ink-soft px-2.5 py-1 text-amber">
            PWA Ready
          </span>
          <span className="rounded-md border border-line bg-ink-soft px-2.5 py-1 text-mint">
            Local-First IndexedDB
          </span>
          <span className="rounded-md border border-line bg-ink-soft px-2.5 py-1 text-text-muted">
            Worker API + SPA
          </span>
        </div>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="*" element={<StudioPlaceholder />} />
    </Routes>
  )
}
