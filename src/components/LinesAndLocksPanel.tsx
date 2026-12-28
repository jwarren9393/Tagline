import { AlertTriangle, Lock, Unlock } from 'lucide-react'
import { ClicheDetector } from '@/services/clicheDetector'
import { LineLockService } from '@/services/lineLockService'
import { SyllableAnalyzer } from '@/services/syllableAnalyzer'
import { normalizedLockSection, type LockedLine } from '@/types/tagline'

interface LinesAndLocksPanelProps {
  lyrics: string
  lockedLines: readonly LockedLine[]
  onToggleLock: (lock: LockedLine) => void
}

export function LinesAndLocksPanel({
  lyrics,
  lockedLines,
  onToggleLock,
}: LinesAndLocksPanelProps) {
  const parsed = LineLockService.parseLines(lyrics)
  const syllableMap = SyllableAnalyzer.analyzeLines(lyrics)
  const clicheHits = ClicheDetector.scan(lyrics)

  const hitsByLine = new Map<number, typeof clicheHits>()
  for (const hit of clicheHits) {
    const idx = hit.lineIndex - 1
    const arr = hitsByLine.get(idx) ?? []
    arr.push(hit)
    hitsByLine.set(idx, arr)
  }

  const isLocked = (sectionTag: string, text: string): boolean => {
    const normSec = sectionTag.trim().toLowerCase()
    const normText = text.trim()
    return lockedLines.some(
      (l) => normalizedLockSection(l) === normSec && l.text.trim() === normText,
    )
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs text-text-muted mb-2">
        Tap the lock icon to pin lines verbatim across Anti-Slop, Optimize, Rescue, Refine,
        Section Regen, and Chat rewrites.
      </p>

      {parsed.map((info) => {
        if (info.isEmpty) return <div key={info.lineIndex} className="h-2" />
        if (info.isTag) {
          return (
            <div
              key={info.lineIndex}
              className="pt-2 pb-0.5 text-xs font-semibold tracking-wide text-amber"
            >
              {info.text.trim()}
            </div>
          )
        }

        const syl = syllableMap.get(info.lineIndex)
        const hits = hitsByLine.get(info.lineIndex) ?? []
        const locked = isLocked(info.sectionTag, info.text)

        return (
          <div
            key={info.lineIndex}
            className={`rounded-lg border px-2.5 py-2 flex items-start justify-between gap-2 ${
              locked
                ? 'border-mint/50 bg-mint/5'
                : hits.length > 0
                  ? 'border-danger/40 bg-danger/5'
                  : 'border-line bg-ink-soft'
            }`}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-sm text-text leading-snug">{info.text}</div>
              {hits.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-danger">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  {hits.map((h, i) => (
                    <span key={`${h.term}-${i}`} className="rounded bg-danger/10 px-1.5 py-0.5">
                      “{h.term}” ({h.familyLabel})
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {syl && (
                <span
                  title={syl.isOutlier ? 'Syllable outlier in section' : 'Estimated syllables'}
                  className={`rounded px-1.5 py-0.5 text-[11px] font-mono ${
                    syl.isOutlier
                      ? 'bg-amber/20 text-amber border border-amber/40'
                      : 'bg-ink text-text-muted border border-line'
                  }`}
                >
                  {syl.syllables}
                </span>
              )}
              <button
                type="button"
                aria-label={locked ? 'Unlock line' : 'Lock line'}
                onClick={() =>
                  onToggleLock({
                    lineIndex: info.lineIndex,
                    sectionTag: info.sectionTag,
                    sectionLineIndex: info.sectionLineIndex,
                    text: info.text.trim(),
                  })
                }
                className={`rounded-md p-1.5 border transition-colors ${
                  locked
                    ? 'border-mint text-mint bg-mint/10'
                    : 'border-line text-text-muted hover:text-text hover:border-text-muted'
                }`}
              >
                {locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
