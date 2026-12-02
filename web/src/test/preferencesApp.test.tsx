/** Preferences around the app: the provider, theme migration, landing page, last visited, settings card. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { PreferencesProvider } from '@/lib/preferences/PreferencesProvider'
import { LandingRedirect } from '@/lib/preferences/LandingRedirect'
import { landingPath, useRecordLastVisited } from '@/lib/preferences/navigation'
import { usePreferenceStore } from '@/lib/preferences/store'
import { PreferencesCard } from '@/components/settings/PreferencesCard'
import { SettingsPage } from '@/pages/SettingsPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { SharedPage } from '@/pages/SharedPage'
import { ToastProvider } from '@/components/ui/Toast'
import { useAuthStore } from '@/store/authStore'
import { useUiStore } from '@/store/uiStore'
import { queryClient } from '@/lib/queryClient'
import { selectLabel } from './helpers'
import type { User } from '@/types'

const owner: User = {
  id: 1, name: 'Asha', email: 'a@example.com', isSuperuser: true, timezone: 'UTC', homeCurrencyCode: 'INR',
  ledgerMode: 'DIRECT', securityQuestionId: 1, createdAt: 'x', updatedAt: 'x',
}

interface Call { method: string; path: string; body?: unknown }
let calls: Call[]
let server: Record<string, unknown>

beforeEach(() => {
  calls = []
  server = {}
  localStorage.clear()
  localStorage.setItem('emx_token', 'ets_test')
  queryClient.setDefaultOptions({ queries: { retry: false } })
  queryClient.clear()
  useAuthStore.setState({ user: owner, isAuthenticated: true, isHydrating: false, hydrateError: null, sessionExpired: false })
  useUiStore.setState({ theme: 'light', sidebarCollapsed: false })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api\/v0\.5/, '')
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (path === '/preferences' && method === 'GET') {
      return new Response(JSON.stringify({ items: Object.entries(server).map(([key, value]) => ({ key, value, updatedAt: 'now' })) }), { status: 200 })
    }
    if (path.startsWith('/preferences')) return new Response(JSON.stringify({ detail: 'ok' }), { status: 200 })
    if (path === '/reports/friend-balances' || path === '/friends/balances') return new Response('[]', { status: 200 })
    return new Response(JSON.stringify({ detail: 'not stubbed' }), { status: 500 })
  }))
})
afterEach(() => vi.unstubAllGlobals())

const wrap = (ui: React.ReactElement, at = '/') => (
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>
    </ToastProvider>
  </QueryClientProvider>
)

describe('PreferencesProvider', () => {
  it('shows the signed-in user\'s saved theme and sidebar once their settings arrive', async () => {
    server['ui.theme'] = { v: 1, data: { theme: 'dark' } }
    server['ui.sidebarCollapsed'] = { v: 1, data: { collapsed: true } }
    render(wrap(<PreferencesProvider><p>app</p></PreferencesProvider>))
    expect(screen.queryByText('app')).not.toBeInTheDocument() // waits for the first answer
    expect(await screen.findByText('app')).toBeInTheDocument()
    expect(useUiStore.getState()).toMatchObject({ theme: 'dark', sidebarCollapsed: true })
    expect(JSON.parse(localStorage.getItem('emx_device')!)).toEqual({ theme: 'dark' }) // for the sign-in screen next time
  })

  it('opens at once from the browser cache and does not wait for the server', async () => {
    localStorage.setItem('emx_prefs:1', JSON.stringify({ entries: { 'ui.theme': { v: 1, data: { theme: 'dark' } } }, pending: {} }))
    render(wrap(<PreferencesProvider><p>app</p></PreferencesProvider>))
    expect(screen.getByText('app')).toBeInTheDocument()
    await waitFor(() => expect(useUiStore.getState().theme).toBe('dark'))
  })

  it('moves the old browser-wide theme and sidebar into the user\'s settings once', async () => {
    localStorage.setItem('emx_ui', JSON.stringify({ state: { theme: 'dark', sidebarCollapsed: true }, version: 0 }))
    render(wrap(<PreferencesProvider><p>app</p></PreferencesProvider>))
    await screen.findByText('app')
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path).sort())
      .toEqual(['/preferences/ui.sidebarCollapsed', '/preferences/ui.theme']), { timeout: 3000 })
    expect(localStorage.getItem('emx_ui')).toBeNull()
  })

  it('does not let the old browser-wide theme override a theme the user already saved', async () => {
    localStorage.setItem('emx_ui', JSON.stringify({ state: { theme: 'dark' }, version: 0 }))
    server['ui.theme'] = { v: 1, data: { theme: 'light' } }
    render(wrap(<PreferencesProvider><p>app</p></PreferencesProvider>))
    await screen.findByText('app')
    await new Promise((r) => setTimeout(r, 700))
    expect(calls.some((c) => c.method === 'PUT' && c.path === '/preferences/ui.theme')).toBe(false)
    expect(useUiStore.getState().theme).toBe('light')
  })

  it('saves a theme switch for this user', async () => {
    render(wrap(<PreferencesProvider><p>app</p></PreferencesProvider>))
    await screen.findByText('app')
    useUiStore.getState().toggleTheme()
    await waitFor(() => expect(calls).toContainEqual({ method: 'PUT', path: '/preferences/ui.theme', body: { value: { v: 1, data: { theme: 'dark' } } } }), { timeout: 3000 })
  })

  it('works without a ledger (nothing to load, nothing saved)', async () => {
    useAuthStore.setState({ user: null })
    render(wrap(<PreferencesProvider><p>app</p></PreferencesProvider>))
    expect(screen.getByText('app')).toBeInTheDocument()
    expect(calls).toEqual([])
  })
})

describe('where the app opens', () => {
  const entry = (data: unknown) => ({ v: 1, data })
  function routes() {
    return wrap(
      <Routes>
        <Route path="/" element={<LandingRedirect />} />
        <Route path="*" element={<Here />} />
      </Routes>,
    )
  }
  function Here() {
    return <p>at {useLocation().pathname}</p>
  }

  it('goes to the dashboard unless the user chose otherwise', async () => {
    render(routes())
    expect(await screen.findByText('at /dashboard')).toBeInTheDocument()
  })

  it('goes to Transactions when that is the choice', async () => {
    usePreferenceStore.setState({ entries: { 'ui.landing': entry({ landing: 'transactions' }) } })
    render(routes())
    expect(await screen.findByText('at /transactions')).toBeInTheDocument()
  })

  it('goes back to the last visited section when that is the choice', async () => {
    usePreferenceStore.setState({ entries: { 'ui.landing': entry({ landing: 'last' }), 'nav.lastVisited': entry({ path: '/reports' }) } })
    render(routes())
    expect(await screen.findByText('at /reports')).toBeInTheDocument()
  })

  it('only ever lands on a known section', () => {
    expect(landingPath('last', '/admin/users')).toBe('/dashboard')
    expect(landingPath('last', 'https://elsewhere.example')).toBe('/dashboard')
    expect(landingPath('last', '/shared')).toBe('/shared')
    expect(landingPath('dashboard', '/shared')).toBe('/dashboard')
  })

  it('remembers the section being viewed, but not Settings or the admin area', () => {
    function Probe() {
      useRecordLastVisited()
      return null
    }
    const { unmount } = render(wrap(<Probe />, '/expenses'))
    expect(usePreferenceStore.getState().entries['nav.lastVisited']?.data).toEqual({ path: '/expenses' })
    unmount()
    usePreferenceStore.setState({ entries: {} })
    render(wrap(<Probe />, '/settings'))
    expect(usePreferenceStore.getState().entries['nav.lastVisited']).toBeUndefined()
  })
})

describe('pages that remember a choice', () => {
  it('Reports reopens on the saved tab and range, and a link still wins', async () => {
    usePreferenceStore.setState({ entries: { 'view.reports': { v: 1, data: { tab: 'budgets', range: '6M' } } } })
    const { unmount } = render(wrap(<ReportsPage />))
    expect(screen.getByRole('tab', { name: 'Budgets' })).toHaveAttribute('aria-selected', 'true')
    unmount()
    render(wrap(<ReportsPage />, '/reports?tab=compare'))
    expect(screen.getByRole('tab', { name: 'Compare' })).toHaveAttribute('aria-selected', 'true')
    expect(usePreferenceStore.getState().entries['view.reports']?.data).toEqual({ tab: 'budgets', range: '6M' }) // the link saved nothing
  })

  it('Reports saves the tab the user picks', async () => {
    const user = userEvent.setup()
    render(wrap(<ReportsPage />))
    await user.click(screen.getByRole('tab', { name: 'Outlook' }))
    expect(usePreferenceStore.getState().entries['view.reports']?.data).toEqual({ tab: 'outlook', range: '12M' })
  })

  it('Shared reopens on the "Paid by" tab the user last used', async () => {
    const user = userEvent.setup()
    usePreferenceStore.setState({ entries: { 'view.sharedPaidBy': { v: 1, data: { paidBy: 'friend' } } } })
    render(wrap(<SharedPage />))
    expect(screen.getByRole('button', { name: 'Friend paid' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'You paid' }))
    expect(usePreferenceStore.getState().entries['view.sharedPaidBy']?.data).toEqual({ paidBy: 'me' })
  })
})

describe('the Settings tabs', () => {
  it('opens on Profile, follows ?tab=, and keeps what was typed when switching tabs', async () => {
    const user = userEvent.setup()
    render(wrap(<SettingsPage />))
    expect(screen.getByRole('tab', { name: 'Profile' })).toHaveAttribute('data-state', 'active')
    await user.click(screen.getByRole('tab', { name: 'Security' }))
    expect(screen.getByRole('tab', { name: 'Security' })).toHaveAttribute('data-state', 'active')
    const field = () => screen.getAllByLabelText('Current password')[0] // the security-question card asks for it too
    await user.type(field(), 'abc')
    await user.click(screen.getByRole('tab', { name: 'Data' }))
    await user.click(screen.getByRole('tab', { name: 'Security' }))
    expect(field()).toHaveValue('abc')
  })

  it('opens the tab named in the link, and falls back to Profile for an unknown one', () => {
    const { unmount } = render(wrap(<SettingsPage />, '/?tab=preferences'))
    expect(screen.getByRole('tab', { name: 'Preferences' })).toHaveAttribute('data-state', 'active')
    unmount()
    render(wrap(<SettingsPage />, '/?tab=bogus'))
    expect(screen.getByRole('tab', { name: 'Profile' })).toHaveAttribute('data-state', 'active')
  })
})

describe('the Preferences card in Settings', () => {
  it('saves the landing page and rows per page, and "Standard" forgets the page size', async () => {
    const user = userEvent.setup()
    render(wrap(<PreferencesCard />))
    await selectLabel(user, screen.getByRole('combobox', { name: 'Open the app on' }), 'Last visited page')
    expect(usePreferenceStore.getState().entries['ui.landing']?.data).toEqual({ landing: 'last' })
    await selectLabel(user, screen.getByRole('combobox', { name: 'Rows per page' }), '50')
    expect(usePreferenceStore.getState().entries['ui.pageSize']?.data).toEqual({ size: 50 })
    await selectLabel(user, screen.getByRole('combobox', { name: 'Rows per page' }), 'Standard')
    expect(usePreferenceStore.getState().entries['ui.pageSize']).toBeUndefined()
  })

  it('resets one saved list view without touching the others', async () => {
    const user = userEvent.setup()
    usePreferenceStore.setState({ entries: { 'view.transactions': { v: 1, data: {} }, 'view.income': { v: 1, data: {} } } })
    render(wrap(<PreferencesCard />))
    expect(screen.getByRole('button', { name: 'Reset Expenses view' })).toBeDisabled() // nothing saved there
    await user.click(screen.getByRole('button', { name: 'Reset Transactions view' }))
    expect(Object.keys(usePreferenceStore.getState().entries)).toEqual(['view.income'])
  })

  it('resets a saved table layout apart from the list\'s filters', async () => {
    const user = userEvent.setup()
    usePreferenceStore.setState({ entries: { 'view.income': { v: 1, data: {} }, 'cols.income': { v: 1, data: {} } } })
    render(wrap(<PreferencesCard />))
    await user.click(screen.getByRole('button', { name: 'Reset Income layout' }))
    expect(Object.keys(usePreferenceStore.getState().entries)).toEqual(['view.income'])
    expect(screen.getByRole('button', { name: 'Reset Income layout' })).toBeDisabled()
  })

  it('resets everything after a confirmation', async () => {
    const user = userEvent.setup()
    usePreferenceStore.setState({ entries: { 'view.transactions': { v: 1, data: {} }, 'ui.landing': { v: 1, data: { landing: 'last' } } } })
    useUiStore.setState({ theme: 'dark' })
    render(wrap(<PreferencesCard />))
    await user.click(screen.getByRole('button', { name: 'Reset all preferences' }))
    expect(Object.keys(usePreferenceStore.getState().entries)).toHaveLength(2) // not yet
    await user.click(await screen.findByRole('button', { name: 'Reset all' }))
    await waitFor(() => expect(usePreferenceStore.getState().entries).toEqual({}))
    expect(useUiStore.getState().theme).toBe('light') // the look goes back to the default too
  })

  it('has nothing to reset when nothing is saved', () => {
    render(wrap(<PreferencesCard />))
    expect(screen.getByRole('button', { name: 'Reset all preferences' })).toBeDisabled()
  })
})
