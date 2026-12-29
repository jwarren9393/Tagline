import { formatUptimeBadge } from '@/types/nanogptCatalog'

interface UptimeBadgeProps {
  uptimePercent: number | null | undefined
  className?: string
}

export function UptimeBadge({ uptimePercent, className = '' }: UptimeBadgeProps) {
  const info = formatUptimeBadge(uptimePercent)
  if (!info) return null

  const tone =
    info.status === 'healthy'
      ? 'border-mint/40 bg-mint/10 text-mint'
      : info.status === 'degraded'
        ? 'border-amber/40 bg-amber/10 text-amber'
        : 'border-danger/40 bg-danger/10 text-danger'

  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none ${tone} ${className}`.trim()}
    >
      {info.label}
    </span>
  )
}
