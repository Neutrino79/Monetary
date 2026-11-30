import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useScrollingDown } from '@/hooks/useScrollingDown'

function scrollTo(top: number, target: HTMLElement = document.body) {
  target.scrollTop = top
  act(() => {
    target.dispatchEvent(new Event('scroll', { bubbles: false }))
  })
}

describe('useScrollingDown', () => {
  it('is false at first and near the top', () => {
    const { result } = renderHook(() => useScrollingDown())
    expect(result.current).toBe(false)
    scrollTo(40)
    expect(result.current).toBe(false)
  })

  it('turns on while scrolling down past the top and off again on the way up', () => {
    const { result } = renderHook(() => useScrollingDown())
    scrollTo(200)
    expect(result.current).toBe(true)
    scrollTo(320)
    expect(result.current).toBe(true)
    scrollTo(250)
    expect(result.current).toBe(false)
  })

  it('ignores tiny movements', () => {
    const { result } = renderHook(() => useScrollingDown())
    scrollTo(200)
    scrollTo(204)
    expect(result.current).toBe(true)
    scrollTo(198)
    expect(result.current).toBe(true)
  })

  it('ignores scrolling inside a dialog or list', () => {
    const { result } = renderHook(() => useScrollingDown())
    const inner = document.createElement('div')
    document.body.appendChild(inner)
    scrollTo(500, inner)
    expect(result.current).toBe(false)
    inner.remove()
  })
})
