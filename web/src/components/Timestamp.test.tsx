import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatRFC3339Local } from './format'
import Timestamp from './Timestamp'

const ISO = '2026-09-19T10:36:20Z'

afterEach(() => vi.unstubAllEnvs())

describe('formatRFC3339Local', () => {
  it.each([
    ['Asia/Jakarta', '2026-09-19T17:36:20+07:00'],
    ['America/New_York', '2026-09-19T06:36:20-04:00'],
    ['Asia/Kolkata', '2026-09-19T16:06:20+05:30'],
    ['UTC', '2026-09-19T10:36:20+00:00'],
  ])('renders in %s', (tz, want) => {
    vi.stubEnv('TZ', tz)
    expect(formatRFC3339Local(ISO)).toBe(want)
  })

  it('drops fractional seconds', () => {
    vi.stubEnv('TZ', 'UTC')
    expect(formatRFC3339Local('2026-09-19T10:36:20.123456789Z')).toBe('2026-09-19T10:36:20+00:00')
  })

  it('returns null for missing or unparseable values', () => {
    expect(formatRFC3339Local('')).toBeNull()
    expect(formatRFC3339Local(undefined)).toBeNull()
    expect(formatRFC3339Local('nope')).toBeNull()
  })
})

const tooltip = () => screen.queryByRole('tooltip')

// A tap or a click as the browser reports it: pointerdown, then click.
function press(el: Element, pointerType: 'mouse' | 'touch') {
  fireEvent.pointerDown(el, { pointerType })
  return fireEvent.click(el)
}

describe('Timestamp', () => {
  it('shows the full timestamp on mouse hover', () => {
    render(<Timestamp iso={ISO}>3mo ago</Timestamp>)
    const label = screen.getByText('3mo ago')
    fireEvent.pointerEnter(label, { pointerType: 'mouse' })
    expect(tooltip()).toHaveTextContent(formatRFC3339Local(ISO)!)
    fireEvent.pointerLeave(label, { pointerType: 'mouse' })
    expect(tooltip()).toBeNull()
  })

  it('toggles on tap and closes on an outside tap or Escape', () => {
    render(<Timestamp iso={ISO}>3mo ago</Timestamp>)
    const label = screen.getByText('3mo ago')
    press(label, 'touch')
    expect(tooltip()).not.toBeNull()
    press(label, 'touch')
    expect(tooltip()).toBeNull()

    press(label, 'touch')
    fireEvent.pointerDown(document.body, { pointerType: 'touch' })
    expect(tooltip()).toBeNull()

    press(label, 'touch')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(tooltip()).toBeNull()
  })

  it('opens on keyboard focus and closes on blur', () => {
    render(<Timestamp iso={ISO}>3mo ago</Timestamp>)
    const label = screen.getByText('3mo ago')
    expect(label).toHaveAttribute('tabindex', '0')
    act(() => label.focus())
    expect(tooltip()).not.toBeNull()
    act(() => label.blur())
    expect(tooltip()).toBeNull()
  })

  it('keeps only one tooltip open', () => {
    render(
      <>
        <Timestamp iso={ISO}>first</Timestamp>
        <Timestamp iso={ISO}>second</Timestamp>
      </>,
    )
    act(() => screen.getByText('first').focus())
    fireEvent.pointerEnter(screen.getByText('second'), { pointerType: 'mouse' })
    expect(screen.getAllByRole('tooltip')).toHaveLength(1)
  })

  it('is hover only inside a link', () => {
    const onClick = vi.fn()
    render(
      <a href="#x" onClick={onClick}>
        <Timestamp iso={ISO} hoverOnly>Sep 19</Timestamp>
      </a>,
    )
    const label = screen.getByText('Sep 19')
    expect(label).not.toHaveAttribute('tabindex')
    press(label, 'touch')
    expect(tooltip()).toBeNull()
    expect(onClick).toHaveBeenCalledTimes(1)
    fireEvent.pointerEnter(label, { pointerType: 'mouse' })
    expect(tooltip()).not.toBeNull()
  })

  it('renders the bare label when there is no timestamp', () => {
    const { container } = render(<Timestamp iso="">—</Timestamp>)
    expect(container.querySelector('time')).toBeNull()
    expect(container).toHaveTextContent('—')
  })
})
