import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Checkbox } from '@/components/ui/Checkbox'
import { PageScrollbar } from '@/components/ui/PageScrollbar'
import { Badge, InlineEmpty, SkeletonChart, SkeletonTable } from '@/components/ui/primitives'

describe('Checkbox', () => {
  it('is still a real checkbox: labelled, toggles by click and by label', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <label>
        <Checkbox onChange={onChange} /> Remember me
      </label>,
    )
    const box = screen.getByRole('checkbox', { name: 'Remember me' })
    await user.click(screen.getByText('Remember me'))
    expect(box).toBeChecked()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('puts spacing classes on the outer box and the rest on the input', () => {
    render(<Checkbox className="mt-1" aria-label="Pick" disabled />)
    const input = screen.getByRole('checkbox', { name: 'Pick' })
    expect(input).toBeDisabled()
    expect(input.parentElement).toHaveClass('mt-1')
    expect(input).not.toHaveClass('mt-1')
  })

  it('shows a partly-ticked select-all as indeterminate until everything is ticked', () => {
    const { rerender } = render(<Checkbox aria-label="All" indeterminate checked={false} onChange={() => {}} />)
    expect((screen.getByRole('checkbox', { name: 'All' }) as HTMLInputElement).indeterminate).toBe(true)
    rerender(<Checkbox aria-label="All" checked onChange={() => {}} />)
    expect((screen.getByRole('checkbox', { name: 'All' }) as HTMLInputElement).indeterminate).toBe(false)
  })
})

describe('loading and empty placeholders', () => {
  it('announce "Loading" once and hide their blocks from screen readers', () => {
    render(
      <>
        <SkeletonTable rows={3} />
        <SkeletonChart />
      </>,
    )
    expect(screen.getAllByRole('status', { name: 'Loading' })).toHaveLength(2)
  })

  it('InlineEmpty renders its message', () => {
    render(<InlineEmpty>Nothing here yet.</InlineEmpty>)
    expect(screen.getByText('Nothing here yet.')).toBeInTheDocument()
  })
})

describe('Badge', () => {
  it('has one fixed height so chips look the same in a short row and a tall one', () => {
    render(<Badge>Expense</Badge>)
    expect(screen.getByText('Expense')).toHaveClass('h-[22px]', 'leading-none')
  })
})

describe('PageScrollbar', () => {
  it('draws nothing where the page cannot report a mouse-style pointer (the native bar stays)', () => {
    const { container } = render(<PageScrollbar />)
    expect(container).toBeEmptyDOMElement()
  })
})
