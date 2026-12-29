import { forwardRef, type TextareaHTMLAttributes } from 'react'

export interface AutoGrowTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string
  minRows?: number
}

/**
 * Multiline textarea that grows vertically with content using a zero-collapse
 * CSS grid mirror (never resets `style.height = 'auto'`), so mobile browsers
 * do not suffer scroll-clamping or scroll-anchoring jumps on every keystroke.
 */
export const AutoGrowTextarea = forwardRef<HTMLTextAreaElement, AutoGrowTextareaProps>(
  function AutoGrowTextarea(
    {
      value,
      minRows = 3,
      rows,
      className = '',
      style,
      placeholder,
      ...rest
    },
    ref,
  ) {
    const effectiveRows = rows ?? minRows
    const mirrorContent = value.length > 0 ? `${value}\u200b` : `${placeholder || ' '}`

    return (
      <div className="grid w-full min-w-0" style={{ overflowAnchor: 'none' }}>
        <div
          aria-hidden="true"
          className={`studio-input ${className} col-start-1 row-start-1 min-w-0 invisible pointer-events-none select-none whitespace-pre-wrap break-words overflow-hidden`}
          style={style}
        >
          {mirrorContent}
        </div>
        <textarea
          {...rest}
          ref={ref}
          rows={effectiveRows}
          value={value}
          placeholder={placeholder}
          style={{ overflowAnchor: 'none', ...style }}
          className={`studio-input overflow-hidden resize-none ${className} col-start-1 row-start-1 w-full h-full min-w-0`}
        />
      </div>
    )
  },
)
