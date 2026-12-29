import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

interface CollapsibleSectionProps {
  /** Label rendered inside the collapsible header toggle. */
  title: ReactNode
  /** Optional leading icon rendered beside the title. */
  icon?: ReactNode
  /** Optional compact badge/pill shown right beside the title. */
  badge?: ReactNode
  /** Optional right-side header actions (Copy, wand, etc.) kept accessible when collapsed. */
  actions?: ReactNode
  /** Optional accessible label for the toggle button. */
  toggleLabel?: string
  /** Start expanded by default. */
  defaultOpen?: boolean
  /** Optional classes applied to the outer section element. */
  className?: string
  /** Optional classes applied to the collapsible body wrapper when open. */
  contentClassName?: string
  children: ReactNode
}

export function CollapsibleSection({
  title,
  icon,
  badge,
  actions,
  toggleLabel,
  defaultOpen = true,
  className = '',
  contentClassName = 'mt-2.5',
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen)
  const contentId = useId()

  return (
    <section
      className={`rounded-xl border border-line bg-ink-elevated px-4 py-3 ${className}`.trim()}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={contentId}
          aria-label={toggleLabel}
          onClick={() => setOpen((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer group"
        >
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-text-muted group-hover:text-text transition-colors" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-text-muted group-hover:text-text transition-colors" />
          )}
          {icon && <span className="shrink-0">{icon}</span>}
          <span className="truncate">{title}</span>
          {badge && <span className="shrink-0">{badge}</span>}
        </button>

        {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
      </div>

      {open && (
        <div id={contentId} className={contentClassName}>
          {children}
        </div>
      )}
    </section>
  )
}
