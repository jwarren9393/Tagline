import { useEffect, useRef, type TextareaHTMLAttributes } from 'react'

export interface AutoGrowTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string
  minRows?: number
}

/**
 * Multiline textarea that grows vertically with content so outer scroll
 * containers receive touch drags cleanly on mobile without nested scrolling.
 */
export function AutoGrowTextarea({
  value,
  minRows = 3,
  className = '',
  onInput,
  style,
  ...rest
}: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])

  return (
    <textarea
      {...rest}
      ref={ref}
      rows={minRows}
      value={value}
      onInput={(e) => {
        const el = e.currentTarget
        el.style.height = 'auto'
        el.style.height = `${el.scrollHeight}px`
        onInput?.(e)
      }}
      style={{ overflow: 'hidden', resize: 'none', ...style }}
      className={`studio-input ${className}`}
    />
  )
}
