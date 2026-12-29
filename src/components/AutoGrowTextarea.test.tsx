// @vitest-environment happy-dom
import { createRef, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AutoGrowTextarea } from '@/components/AutoGrowTextarea'

function ControlledHarness({
  initial = '',
  minRows,
  rows,
  className,
  placeholder,
}: {
  initial?: string
  minRows?: number
  rows?: number
  className?: string
  placeholder?: string
}) {
  const [value, setValue] = useState(initial)
  return (
    <AutoGrowTextarea
      aria-label="Lyrics"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      minRows={minRows}
      rows={rows}
      className={className}
      placeholder={placeholder}
    />
  )
}

describe('AutoGrowTextarea', () => {
  it('handles controlled edits, newlines, and deletions without collapsing style.height to auto', () => {
    const { container } = render(
      <ControlledHarness initial={'[Verse 1]\nLine one'} placeholder="Write lyrics…" />,
    )

    const textarea = screen.getByLabelText('Lyrics') as HTMLTextAreaElement
    const mirror = container.querySelector('[aria-hidden="true"]') as HTMLDivElement

    expect(mirror).toBeTruthy()
    expect(textarea.style.height).toBe('')
    expect(textarea.style.overflowAnchor).toBe('none')
    expect(mirror.textContent).toBe('[Verse 1]\nLine one\u200b')

    // Add a trailing newline
    fireEvent.change(textarea, { target: { value: '[Verse 1]\nLine one\n' } })
    expect(textarea.value).toBe('[Verse 1]\nLine one\n')
    expect(textarea.style.height).not.toBe('auto')
    expect(textarea.style.height).toBe('')
    expect(mirror.textContent).toBe('[Verse 1]\nLine one\n\u200b')

    // Delete back down
    fireEvent.change(textarea, { target: { value: '[Verse 1]' } })
    expect(textarea.value).toBe('[Verse 1]')
    expect(textarea.style.height).not.toBe('auto')
    expect(textarea.style.height).toBe('')
    expect(mirror.textContent).toBe('[Verse 1]\u200b')

    // Clear completely falls back to placeholder in mirror
    fireEvent.change(textarea, { target: { value: '' } })
    expect(textarea.value).toBe('')
    expect(mirror.textContent).toBe('Write lyrics…')
  })

  it('forwards ref, className, placeholder, rows, and minRows properly', () => {
    const ref = createRef<HTMLTextAreaElement>()
    render(
      <AutoGrowTextarea
        ref={ref}
        aria-label="Style Prompt"
        value="indie rock"
        onChange={() => {}}
        rows={6}
        minRows={3}
        className="font-mono max-h-40 overflow-y-auto"
        placeholder="Describe the style"
      />,
    )

    const textarea = screen.getByLabelText('Style Prompt') as HTMLTextAreaElement
    expect(ref.current).toBe(textarea)
    expect(textarea.getAttribute('rows')).toBe('6')
    expect(textarea.placeholder).toBe('Describe the style')
    expect(textarea.className).toContain('font-mono')
    expect(textarea.className).toContain('max-h-40')
    expect(textarea.className).toContain('overflow-y-auto')
    expect(textarea.style.overflow).toBe('')
  })

  it('uses minRows when rows prop is omitted', () => {
    render(
      <AutoGrowTextarea
        aria-label="Notes"
        value=""
        onChange={() => {}}
        minRows={5}
      />,
    )

    const textarea = screen.getByLabelText('Notes') as HTMLTextAreaElement
    expect(textarea.getAttribute('rows')).toBe('5')
  })
})
