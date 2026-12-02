/** Saved view state: lists reopen as the user left them, a link beats it, stale references are skipped. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { TransactionTable } from '@/components/domain/TransactionTable'
import {
  defaultTransactionView,
  isDefaultView,
  parseTransactionView,
} from '@/components/domain/transactionView'
import { ToastProvider } from '@/components/ui/Toast'
import { useAuthStore } from '@/store/authStore'
import { usePreferenceStore } from '@/lib/preferences/store'
import { queryClient } from '@/lib/queryClient'
import type { User } from '@/types'

const owner: User = {
  id: 1, name: 'Asha', email: 'a@example.com', isSuperuser: true, timezone: 'UTC', homeCurrencyCode: 'INR',
  ledgerMode: 'DIRECT', securityQuestionId: 1, createdAt: 'x', updatedAt: 'x',
}
const money = (points: number) => ({ points, major: `INR ${(points / 100).toFixed(2)}`, currency: 'INR' })
const txn = (id: number, description: string) => ({
  id, type: 'expense', description, memo: null, date: '2026-10-21', currency: 'INR', status: 'posted', amount: money(10000 * id),
  accountId: null, toAccountId: null, categoryId: null, friendId: null, direction: null, yourShare: null, splits: null,
  refundOfId: null, correctionOf: null, replacedBy: null, createdAt: 'x', updatedAt: 'x', groupKey: null, tags: [],
})
const category = { id: 7, name: 'Food', parentId: null, color: '#aabbcc', kind: 'expense', isActive: true }

let urls: URL[]
beforeEach(() => {
  urls = []
  localStorage.setItem('emx_token', 'ets_test')
  queryClient.setDefaultOptions({ queries: { retry: false } })
  queryClient.clear()
  useAuthStore.setState({ user: owner, isAuthenticated: true, isHydrating: false, hydrateError: null, sessionExpired: false })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    urls.push(url)
    const path = url.pathname.replace(/^\/api\/v0\.5/, '')
    const bodies: Record<string, unknown> = {
      '/transactions': { items: [txn(1, 'Coffee')], total: 1, limit: 12, offset: 0 },
      '/categories': [category],
      '/tags': [{ id: 1, name: 'goa', uses: 2 }],
    }
    return new Response(JSON.stringify(path in bodies ? bodies[path] : []), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
})
afterEach(() => vi.unstubAllGlobals())

const KEY = 'view.transactions'
const save = (data: unknown) => usePreferenceStore.setState({ entries: { [KEY]: { v: 1, data } } })
const saved = () => usePreferenceStore.getState().entries[KEY]

function renderTable(at = '/') {
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[at]}>
          <TransactionTable viewKey={KEY} allowedTypes={['expense']} title="Expenses" description="d" />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
}
const listCalls = () => urls.filter((u) => u.pathname.endsWith('/transactions'))
const lastList = () => listCalls()[listCalls().length - 1]

describe('the saved transaction view', () => {
  it('reopens on the saved date range, filters, sorting and grouping, and says so', async () => {
    save({ ...defaultTransactionView(), range: { mode: 'custom', from: '2026-03-05', to: '2026-03-09' }, categoryId: '7', sortKey: 'amount', sortDir: 'asc', groupBy: 'category' })
    renderTable()
    await screen.findByText('Coffee')
    const q = lastList().searchParams
    expect([q.get('dateFrom'), q.get('dateTo'), q.get('categoryId'), q.get('sort'), q.get('direction'), q.get('groupBy')])
      .toEqual(['2026-03-05', '2026-03-09', '7', 'amount', 'asc', 'category'])
    expect(screen.getByText('Filters restored · 5 Mar 2026 – 9 Mar 2026')).toBeInTheDocument() // announced; the toolbar shows only a small icon
  })

  it('says nothing when the saved view is just the defaults', async () => {
    save(defaultTransactionView())
    renderTable()
    await screen.findByText('Coffee')
    expect(screen.queryByText(/Filters restored/)).not.toBeInTheDocument()
  })

  it('Reset goes back to a fresh list and forgets the saved view', async () => {
    const user = userEvent.setup()
    save({ ...defaultTransactionView(), range: { mode: 'all' }, categoryId: '7', sortKey: 'amount', groupBy: 'category' })
    renderTable()
    await screen.findByText('Coffee')
    await user.click(screen.getByRole('button', { name: 'Filters restored' }))
    await user.click(await screen.findByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(lastList().searchParams.get('categoryId')).toBeNull())
    expect(lastList().searchParams.get('sort')).toBe('date')
    expect(lastList().searchParams.get('dateFrom')).not.toBeNull() // the current month again
    expect(screen.queryByText(/Filters restored/)).not.toBeInTheDocument()
    expect(saved()).toBeUndefined()
  })

  it('a link wins over the saved view and does not overwrite it', async () => {
    save({ ...defaultTransactionView(), categoryId: '7', groupBy: 'category' })
    renderTable('/?tag=goa')
    await screen.findByText('Coffee')
    expect(lastList().searchParams.getAll('tag')).toEqual(['goa'])
    expect(lastList().searchParams.get('categoryId')).toBeNull()
    expect(lastList().searchParams.get('groupBy')).toBeNull()
    expect(screen.queryByText(/Filters restored/)).not.toBeInTheDocument()
    expect((saved()?.data as { groupBy: string }).groupBy).toBe('category') // still what the user saved
  })

  it('saves the user\'s own changes but not the search text', async () => {
    const user = userEvent.setup()
    renderTable()
    await screen.findByText('Coffee')
    expect(saved()).toBeUndefined() // opening a list saves nothing
    await user.click(screen.getByRole('button', { name: /Group by/ }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'Category' }))
    await waitFor(() => expect((saved()?.data as { groupBy: string }).groupBy).toBe('category'))
    await user.click(screen.getByRole('button', { name: /Search/ }))
    await user.type(screen.getByRole('searchbox'), 'pizza')
    expect(JSON.stringify(saved())).not.toContain('pizza')
  })

  it('skips a saved category that no longer exists instead of asking for it', async () => {
    save({ ...defaultTransactionView(), categoryId: '999', sortKey: 'amount' })
    renderTable()
    await screen.findByText('Coffee')
    expect(listCalls().every((u) => u.searchParams.get('categoryId') === null)).toBe(true) // never requested
    expect(lastList().searchParams.get('sort')).toBe('amount') // the rest of the view still applies
    expect(screen.getByText(/no longer exist/, { selector: '[role="status"]' })).toBeInTheDocument()
  })

  it('ignores a corrupt saved view', async () => {
    save({ range: { mode: 'custom', from: '2026-09-01', to: '2026-03-01' }, sortKey: 'bogus', groupBy: 7 })
    renderTable()
    await screen.findByText('Coffee')
    expect(lastList().searchParams.get('sort')).toBe('date')
    expect(lastList().searchParams.get('groupBy')).toBeNull()
    expect(lastList().searchParams.get('dateFrom')).toMatch(/-01$/) // back to the current month
  })
})

describe('parseTransactionView', () => {
  it('keeps what is valid and defaults the rest', () => {
    const view = parseTransactionView({ range: { mode: 'month', month: '2026-13' }, accountId: '4', categoryId: 'x', type: 'nope', sortDir: 'asc' })
    expect(view).toMatchObject({ accountId: '4', categoryId: '', type: '', sortDir: 'asc', sortKey: 'date', groupBy: 'none' })
    expect(view?.range.mode).toBe('month')
    expect(parseTransactionView('text')).toBeNull()
    expect(isDefaultView(parseTransactionView({})!)).toBe(true)
  })

  it('accepts open-ended custom ranges and the all-time range, rejects reversed or malformed ones', () => {
    expect(parseTransactionView({ range: { mode: 'all' } })?.range).toEqual({ mode: 'all' })
    expect(parseTransactionView({ range: { mode: 'custom', from: '2026-01-01', to: '' } })?.range).toEqual({ mode: 'custom', from: '2026-01-01', to: '' })
    expect(parseTransactionView({ range: { mode: 'custom', from: '2026-05-01', to: '2026-01-01' } })?.range.mode).toBe('month')
    expect(parseTransactionView({ range: { mode: 'custom', from: 'yesterday', to: '' } })?.range.mode).toBe('month')
  })
})
