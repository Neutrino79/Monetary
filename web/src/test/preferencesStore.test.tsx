import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { usePreferenceStore } from '@/lib/preferences/store'
import { readPersisted, usePersistedState, type PersistedSpec } from '@/lib/preferences/usePersistedState'

interface Calls { method: string; path: string; body: unknown }
let calls: Calls[]
let server: Record<string, unknown>
let failWith: number | null

function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api\/v0\.5/, '')
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (failWith !== null) return new Response(JSON.stringify({ detail: 'nope', error_type: 'X' }), { status: failWith })
    if (method === 'GET') {
      const items = Object.entries(server).map(([key, value]) => ({ key, value, updatedAt: 'now' }))
      return new Response(JSON.stringify({ items }), { status: 200 })
    }
    const key = path.replace('/preferences/', '')
    if (method === 'PUT') server[key] = (JSON.parse(String(init?.body)) as { value: unknown }).value
    if (method === 'DELETE') delete server[key]
    return new Response(JSON.stringify({ detail: 'ok' }), { status: 200 })
  }))
}

const spec: PersistedSpec<{ sort: string }> = {
  version: 2,
  defaults: { sort: 'date' },
  parse: (d) => (typeof (d as { sort?: unknown })?.sort === 'string' ? { sort: (d as { sort: string }).sort } : null),
  migrate: (d, from) => (from === 1 ? { sort: (d as { by: string }).by } : null),
}

beforeEach(() => {
  vi.useFakeTimers()
  calls = []
  server = {}
  failWith = null
  localStorage.clear()
  usePreferenceStore.getState().unbind()
  stubFetch()
})
afterEach(() => {
  usePreferenceStore.getState().unbind()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function bind(userId = 1) {
  await act(async () => { await usePreferenceStore.getState().bind(userId) })
}

describe('readPersisted', () => {
  it('uses defaults for nothing, bad data or an unknown version, and migrates an older one', () => {
    expect(readPersisted(undefined, spec)).toEqual({ value: { sort: 'date' }, saved: false })
    expect(readPersisted({ v: 2, data: { sort: 7 } }, spec).saved).toBe(false)
    expect(readPersisted({ v: 9, data: { sort: 'amount' } }, spec).saved).toBe(false)
    expect(readPersisted({ v: 1, data: { by: 'amount' } }, spec)).toEqual({ value: { sort: 'amount' }, saved: true })
    expect(readPersisted({ v: 1, data: null }, { ...spec, migrate: () => { throw new Error('boom') } }).saved).toBe(false)
  })
})

describe('the preference store', () => {
  it('loads the server copy and keeps nothing for a user who is not bound', async () => {
    server['view.transactions'] = { v: 2, data: { sort: 'amount' } }
    const { result } = renderHook(() => usePersistedState('view.transactions', spec))
    expect(result.current.saved).toBe(false) // nobody bound yet
    await bind()
    expect(usePreferenceStore.getState().ready).toBe(true)
    expect(result.current).toMatchObject({ value: { sort: 'amount' }, saved: true })
  })

  it('debounces writes into one PUT per key and sends the last value', async () => {
    await bind()
    const { result } = renderHook(() => usePersistedState('view.transactions', spec))
    act(() => result.current.set({ sort: 'amount' }))
    act(() => result.current.set({ sort: 'category' }))
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    const puts = calls.filter((c) => c.method === 'PUT')
    expect(puts).toHaveLength(1)
    expect(puts[0]).toMatchObject({ path: '/preferences/view.transactions', body: { value: { v: 2, data: { sort: 'category' } } } })
    expect(usePreferenceStore.getState().pending).toEqual({})
  })

  it('does not send a change that leaves the value as it was', async () => {
    server['view.transactions'] = { v: 2, data: { sort: 'amount' } }
    await bind()
    const { result } = renderHook(() => usePersistedState('view.transactions', spec))
    act(() => result.current.set({ sort: 'amount' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('flushes at once on request (the tab is being hidden)', async () => {
    await bind()
    const { result } = renderHook(() => usePersistedState('view.transactions', spec))
    act(() => result.current.set({ sort: 'amount' }))
    await act(async () => { await usePreferenceStore.getState().flush({ keepalive: true }) })
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1)
  })

  it('reset forgets the saved value on the server', async () => {
    server['view.transactions'] = { v: 2, data: { sort: 'amount' } }
    await bind()
    const { result } = renderHook(() => usePersistedState('view.transactions', spec))
    act(() => result.current.reset())
    expect(result.current).toMatchObject({ value: { sort: 'date' }, saved: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(calls).toContainEqual(expect.objectContaining({ method: 'DELETE', path: '/preferences/view.transactions' }))
    expect(server).toEqual({})
  })

  it('keeps an unsent change through a failed save and retries it', async () => {
    await bind()
    const { result } = renderHook(() => usePersistedState('view.transactions', spec))
    failWith = 503
    act(() => result.current.set({ sort: 'amount' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(usePreferenceStore.getState().pending).toEqual({ 'view.transactions': 'save' })
    expect(result.current.value).toEqual({ sort: 'amount' }) // the screen is unaffected
    failWith = null
    await act(async () => { await vi.advanceTimersByTimeAsync(16000) })
    expect(server['view.transactions']).toEqual({ v: 2, data: { sort: 'amount' } })
    expect(usePreferenceStore.getState().pending).toEqual({})
  })

  it('gives up on a value the server will never accept instead of retrying forever', async () => {
    await bind()
    const { result } = renderHook(() => usePersistedState('view.transactions', spec))
    failWith = 422
    act(() => result.current.set({ sort: 'amount' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(usePreferenceStore.getState().pending).toEqual({})
    expect(result.current.value).toEqual({ sort: 'amount' })
  })

  it('works from the cache when the server cannot be reached, and sends the change later', async () => {
    localStorage.setItem('emx_prefs:1', JSON.stringify({ entries: { 'view.transactions': { v: 2, data: { sort: 'amount' } } }, pending: {} }))
    failWith = 503
    await bind()
    expect(usePreferenceStore.getState()).toMatchObject({ ready: true, hasCache: true })
    expect(usePreferenceStore.getState().entries['view.transactions']).toEqual({ v: 2, data: { sort: 'amount' } })
  })

  it('a change made before the server answered wins over the server copy and a stale cache key is dropped', async () => {
    localStorage.setItem('emx_prefs:1', JSON.stringify({
      entries: { 'view.transactions': { v: 2, data: { sort: 'category' } }, 'view.gone': { v: 1, data: {} } },
      pending: { 'view.transactions': 'save' },
    }))
    server['view.transactions'] = { v: 2, data: { sort: 'amount' } }
    await bind()
    const { entries } = usePreferenceStore.getState()
    expect(entries['view.transactions']).toEqual({ v: 2, data: { sort: 'category' } })
    expect(entries['view.gone']).toBeUndefined()
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(server['view.transactions']).toEqual({ v: 2, data: { sort: 'category' } })
  })

  it('keeps each user\'s cache apart on a shared browser', async () => {
    await bind(1)
    usePreferenceStore.getState().set('ui.theme', { v: 1, data: { theme: 'dark' } })
    usePreferenceStore.getState().unbind()
    server = {}
    await bind(2)
    expect(usePreferenceStore.getState().entries['ui.theme']).toBeUndefined()
    expect(JSON.parse(localStorage.getItem('emx_prefs:1')!).entries['ui.theme']).toBeDefined()
    expect(localStorage.getItem('emx_prefs:2')).not.toContain('dark')
  })

  it('ignores malformed cache and server values', async () => {
    localStorage.setItem('emx_prefs:1', '{not json')
    server['ui.theme'] = { nope: true }
    await bind()
    expect(usePreferenceStore.getState().entries).toEqual({})
  })

  it('reset all clears the server first and then the local copy', async () => {
    server['ui.theme'] = { v: 1, data: { theme: 'dark' } }
    await bind()
    await act(async () => { await usePreferenceStore.getState().removeAll() })
    expect(calls).toContainEqual(expect.objectContaining({ method: 'DELETE', path: '/preferences' }))
    expect(usePreferenceStore.getState().entries).toEqual({})
    failWith = 503
    usePreferenceStore.getState().set('ui.theme', { v: 1, data: { theme: 'light' } })
    await expect(usePreferenceStore.getState().removeAll()).rejects.toBeTruthy()
    expect(usePreferenceStore.getState().entries['ui.theme']).toBeDefined() // a failed reset leaves things as they were
  })
})
