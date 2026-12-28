import { useMemo, useState } from 'react'
import { Copy, RotateCcw } from 'lucide-react'
import {
  computeLineDiff,
  extractSectionTags,
  formatUnifiedDiff,
  revertSection,
} from '@/services/diffService'
import type { AbVariant, SongVersion } from '@/types/tagline'

interface DiffPanelProps {
  currentLyrics: string
  originalRescueLyrics?: string
  versions: readonly SongVersion[]
  abVariants?: readonly AbVariant[]
  onRevertLyrics: (nextLyrics: string, label: string) => void
  onCopyNotice: (msg: string) => void
}

interface DiffTarget {
  id: string
  label: string
  lyrics: string
}

export function DiffPanel({
  currentLyrics,
  originalRescueLyrics,
  versions,
  abVariants = [],
  onRevertLyrics,
  onCopyNotice,
}: DiffPanelProps) {
  const targets = useMemo<DiffTarget[]>(() => {
    const list: DiffTarget[] = []
    if (originalRescueLyrics && originalRescueLyrics.trim().length > 0) {
      list.push({ id: 'original_input', label: 'Original Input', lyrics: originalRescueLyrics })
    }
    if (versions.length > 0) {
      list.push({ id: 'initial_draft', label: 'Initial Draft', lyrics: versions[0].lyrics })
    }
    if (versions.length >= 2) {
      const prev = versions[versions.length - 2]
      list.push({
        id: 'previous_version',
        label: `Previous (${prev.label})`,
        lyrics: prev.lyrics,
      })
    }
    for (const v of abVariants) {
      list.push({
        id: `ab_${v.label}`,
        label: `A/B: ${v.label} (${v.evalPct}%)`,
        lyrics: v.lyrics,
      })
    }
    return list
  }, [originalRescueLyrics, versions, abVariants])

  const [selectedId, setSelectedId] = useState<string>('')
  const activeTarget = targets.find((t) => t.id === selectedId) ?? targets[0] ?? null

  const diff = useMemo(
    () => (activeTarget ? computeLineDiff(activeTarget.lyrics, currentLyrics) : []),
    [activeTarget, currentLyrics],
  )

  const sectionTags = useMemo(
    () => (activeTarget ? extractSectionTags(activeTarget.lyrics) : []),
    [activeTarget],
  )

  if (!activeTarget) {
    return (
      <p className="text-xs text-text-muted">
        No comparison baseline yet. Edit, refine, run A/B, or open a Lyric Rescue session to diff
        changes.
      </p>
    )
  }

  const hasChanges = diff.some((d) => d.kind !== 'same')

  async function handleCopyDiff(): Promise<void> {
    if (!activeTarget) return
    const text = formatUnifiedDiff(diff, activeTarget.label, 'Current')
    try {
      await navigator.clipboard.writeText(text)
      onCopyNotice('Copied diff to clipboard.')
    } catch {
      onCopyNotice('Could not access clipboard.')
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <label htmlFor="diff-target-select" className="text-xs text-text-muted shrink-0">
            Compare against:
          </label>
          <select
            id="diff-target-select"
            value={activeTarget.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="studio-input py-1.5 text-xs w-auto max-w-[220px]"
          >
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <button type="button" onClick={handleCopyDiff} className="studio-btn-outline text-xs py-1.5">
          <Copy className="h-3.5 w-3.5" />
          Copy Diff
        </button>
      </div>

      {!hasChanges ? (
        <div className="rounded-lg border border-line bg-ink-soft px-3 py-4 text-xs text-text-muted">
          No differences between Current and {activeTarget.label}.
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-ink overflow-x-auto">
          <div className="font-mono text-xs divide-y divide-line/30">
            {diff.map((row, idx) => (
              <div
                key={idx}
                className={`px-3 py-1 whitespace-pre-wrap break-words ${
                  row.kind === 'added'
                    ? 'bg-mint/10 text-mint'
                    : row.kind === 'removed'
                      ? 'bg-danger/10 text-danger line-through decoration-danger/60'
                      : 'text-text-muted'
                }`}
              >
                <span className="inline-block w-4 select-none opacity-70">
                  {row.kind === 'added' ? '+' : row.kind === 'removed' ? '-' : ' '}
                </span>
                {row.text || ' '}
              </div>
            ))}
          </div>
        </div>
      )}

      {sectionTags.length > 0 && hasChanges && (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-text-muted">
            Revert a single section back to {activeTarget.label}:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sectionTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  const next = revertSection(currentLyrics, activeTarget.lyrics, tag)
                  onRevertLyrics(next, `Reverted ${tag}`)
                }}
                className="studio-btn-outline text-xs py-1 px-2.5"
              >
                <RotateCcw className="h-3 w-3 text-amber" />
                {tag}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
