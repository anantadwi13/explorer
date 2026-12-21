import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Dialog from './Dialog'

describe('Dialog buttons', () => {
  it('shows what it is given in order and focuses the enabled primary action', () => {
    render(
      <Dialog
        title="Delete?"
        message="Sure?"
        onEscape={() => {}}
        actions={[
          { label: 'Cancel', onClick: vi.fn() },
          { label: 'Delete', primary: true, danger: true, onClick: vi.fn() },
        ]}
      />,
    )
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Cancel', 'Delete'])
    expect(buttons[1]).toHaveClass('danger')
    expect(buttons[1]).toHaveFocus()
  })

  it('focuses the first button when the primary one is disabled', () => {
    render(
      <Dialog
        title="x"
        onEscape={() => {}}
        actions={[
          { label: 'Cancel', onClick: vi.fn() },
          { label: 'Go', primary: true, disabled: true, onClick: vi.fn() },
        ]}
      />,
    )
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })
})
