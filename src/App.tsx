import { Link, Route, Routes } from 'react-router'
import { Settings } from 'lucide-react'
import { SettingsScreen } from '@/screens/SettingsScreen'

function StudioHome() {
  return (
    <div className="min-h-dvh bg-ink text-text flex flex-col items-center justify-center px-6 py-12">
      <main className="w-full max-w-xl rounded-xl border border-line bg-ink-elevated p-6 sm:p-8">
        <div className="flex items-start justify-between gap-3">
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

          <Link to="/settings" className="studio-btn-outline shrink-0 text-xs">
            <Settings className="h-4 w-4 text-amber" />
            Settings
          </Link>
        </div>

        <p className="mt-5 text-sm leading-relaxed text-text-muted">
          Phase 1 core craft brain, local IndexedDB storage, portable{' '}
          <code className="text-text">.tagline.json</code> backups, and NanoGPT streaming client are
          ready. Open Settings to configure your API key, billing mode, and models.
        </p>

        <div className="mt-6 flex flex-wrap gap-2 text-xs font-medium">
          <span className="rounded-md border border-line bg-ink-soft px-2.5 py-1 text-amber">
            Craft Brain Ready
          </span>
          <span className="rounded-md border border-line bg-ink-soft px-2.5 py-1 text-mint">
            Local-First IndexedDB
          </span>
          <span className="rounded-md border border-line bg-ink-soft px-2.5 py-1 text-text-muted">
            Offline Fonts
          </span>
        </div>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/settings" element={<SettingsScreen />} />
      <Route path="*" element={<StudioHome />} />
    </Routes>
  )
}
