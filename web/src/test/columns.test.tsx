/** Configurable table columns: the layout rules, every cell for every type, and the Columns menu in the table. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { Transaction } from '@/types'
import { TransactionTable } from '@/components/domain/TransactionTable'
import { renderCell } from '@/components/domain/TransactionCells'
import { billSummary, friendNames, ALL_TYPES } from '@/components/domain/transactionCellText'
import {
  COLUMNS, availableColumnIds, columnDef, columnsKey, defaultColumnLayout, isDefaultLayout, menuGroups, moveShown, parseColumnLayout, visibleColumns, type ColumnId,
} from '@/components/domain/transactionColumns'
import { ToastProvider } from '@/components/ui/Toast'
import { useAuthStore } from '@/store/authStore'
import { usePreferenceStore } from '@/lib/preferences/store'
import { queryClient } from '@/lib/queryClient'
import type { User } from '@/types'

const owner: User = {
  id: 1, name: 'Asha', email: 'a@example.com', isSuperuser: true, timezone: 'UTC', homeCurrencyCode: 'INR',
  ledgerMode: 'DIRECT', securityQuestionId: 1, createdAt: 'x', updatedAt: 'x',
}

const lookups = {
  getAccount: (id?: number | null) => (id == null ? undefined : ({ id, name: id === 1 ? 'Everyday Bank' : 'Savings' } as never)),
  getCategory: (id?: number | null) => (id == null ? undefined : ({ id, name: 'Food', color: '#aabbcc' } as never)),
  getFriend: (id?: number | null) => (id == null ? undefined : ({ id, name: id === 5 ? 'Ravi' : 'Meera' } as never)),
} as never

const base = (type: Transaction['type'], extra: Partial<Transaction> = {}): Transaction => ({
  id: 1, type, description: `A ${type}`, memo: null, date: '2026-11-21', currency: 'INR', status: 'posted', createdAt: 'x', updatedAt: 'x',
  amount: 1250, tags: [], accountId: 1, ...extra,
} as Transaction)

const SAMPLES: Transaction[] = [
  base('income', { categoryId: 3 }),
  base('expense', { categoryId: 3, memo: 'lunch\nwith the team', tags: ['goa', 'work'] }),
  base('transfer', { toAccountId: 2 }),
  base('split', { categoryId: 3, yourShare: 400, splits: [{ friendId: 5, share: 450 }, { friendId: 6, share: 400 }, { friendId: 7, share: 0 }],
    bill: [{ friendId: 5, amount: 450, paid: 100, matched: 0, remaining: 350, status: 'partial' }, { friendId: 6, amount: 400, paid: 0, matched: 0, remaining: 400, status: 'unpaid' }] }),
  base('fronted', { friendId: 5, accountId: undefined, bill: [{ friendId: 5, amount: 1250, paid: 1250, matched: 0, remaining: 0, status: 'paid' }] }),
  base('settlement', { friendId: 6, direction: 'receive' }),
  base('refund', { categoryId: 3, refundOfId: 9 }),
  base('adjustment', { direction: 'increase' }),
]

function Cell({ id, t, showsNotes = false, fixed = false }: { id: ColumnId; t: Transaction; showsNotes?: boolean; fixed?: boolean }): ReactNode {
  return <div data-testid="cell">{renderCell(id, t, { lookups, fixed, showsNotes })}</div>
}

describe('column layout rules', () => {
  it('starts as today\'s seven columns, with the new ones available but hidden', () => {
    const layout = defaultColumnLayout()
    expect(visibleColumns(layout).map((c) => c.id)).toEqual(['date', 'description', 'type', 'category', 'account', 'tags', 'amount'])
    expect([...layout.hidden].sort()).toEqual(['billStatus', 'currency', 'friend', 'notes', 'yourShare'])
    expect(isDefaultLayout(layout)).toBe(true)
  })

  it('offers no system columns', () => {
    const ids = COLUMNS.map((c) => c.id as string)
    for (const system of ['id', 'createdAt', 'updatedAt', 'status', 'correctionOf', 'replacedBy', 'groupKey']) expect(ids).not.toContain(system)
  })

  it('keeps what is valid: drops unknown columns and duplicates, and never hides the required ones', () => {
    const layout = parseColumnLayout({ order: ['amount', 'nope', 'date', 'amount', 'description'], hidden: ['description', 'amount', 'date', 'zzz'], widths: {} })!
    expect(layout.order.slice(0, 3)).toEqual(['amount', 'date', 'description'])
    expect(layout.hidden).toContain('date')
    expect(layout.hidden).not.toContain('description')
    expect(layout.hidden).not.toContain('amount')
    expect(layout.hidden).not.toContain('zzz')
    expect(new Set(layout.order).size).toBe(COLUMNS.length) // every column is accounted for
  })

  it('places a column added since after the one before it, hidden unless shown by default', () => {
    // a layout saved before Friend and Notes existed
    const old = COLUMNS.filter((c) => !['friend', 'notes', 'yourShare', 'billStatus', 'currency'].includes(c.id)).map((c) => c.id)
    const layout = parseColumnLayout({ order: old, hidden: [], widths: {} })!
    expect(layout.order.indexOf('friend')).toBe(layout.order.indexOf('account') + 1)
    expect(layout.hidden.sort()).toEqual(['billStatus', 'currency', 'friend', 'notes', 'yourShare'])
  })

  it('keeps widths within limits and ignores junk', () => {
    const layout = parseColumnLayout({ order: [], hidden: [], widths: { amount: 5, description: 99999, date: 150.4, type: 'wide', nope: 200 } })!
    expect(layout.widths).toEqual({ amount: columnDef('amount').minWidth, description: 900, date: 150 })
  })

  it('rejects data that is not an object', () => {
    expect(parseColumnLayout('x')).toBeNull()
    expect(parseColumnLayout(null)).toBeNull()
  })

  it('saves under a key of its own per screen', () => {
    expect(columnsKey('view.income')).toBe('cols.income')
    expect(columnsKey('view.transactions')).toBe('cols.transactions')
  })
})

describe('every column for every kind of transaction', () => {
  it.each(COLUMNS.map((c) => c.id))('%s draws something sensible for all transaction types', (id) => {
    for (const t of SAMPLES) {
      const { unmount } = render(<Cell id={id} t={t} />)
      const text = screen.getByTestId('cell').textContent ?? ''
      expect(text.trim().length, `${id} on a ${t.type}`).toBeGreaterThan(0) // a value or a dash, never an empty cell
      expect(text).not.toMatch(/undefined|null|NaN/)
      unmount()
    }
  })

  it('covers every transaction type the app has', () => {
    expect(SAMPLES.map((t) => t.type).sort()).toEqual([...ALL_TYPES].sort())
  })

  it('shows friends for splits, friend-paid expenses and settlements only', () => {
    expect(friendNames(SAMPLES[3], lookups)).toEqual(['Ravi', 'Meera', 'Meera'])
    expect(friendNames(SAMPLES[4], lookups)).toEqual(['Ravi'])
    expect(friendNames(SAMPLES[5], lookups)).toEqual(['Meera'])
    expect(friendNames(SAMPLES[1], lookups)).toEqual([])
    render(<Cell id="friend" t={SAMPLES[3]} />)
    expect(screen.getByTestId('cell')).toHaveTextContent('Ravi, Meera +1') // long lists are shortened, the tooltip has them all
  })

  it('shows your share only for a split', () => {
    const { unmount } = render(<Cell id="yourShare" t={SAMPLES[3]} />)
    expect(screen.getByTestId('cell')).toHaveTextContent('400')
    unmount()
    render(<Cell id="yourShare" t={SAMPLES[1]} />)
    expect(screen.getByTestId('cell')).toHaveTextContent('—')
  })

  it('summarises a bill as settled, partly settled or unpaid with what is left', () => {
    expect(billSummary(SAMPLES[3])).toEqual({ tone: 'partial', left: 750 })
    expect(billSummary(SAMPLES[4])).toEqual({ tone: 'paid', left: 0 })
    expect(billSummary(SAMPLES[1])).toBeNull()
    const unpaid = base('split', { bill: [{ friendId: 5, amount: 10, paid: 0, matched: 0, remaining: 10, status: 'unpaid' }] })
    expect(billSummary(unpaid)).toEqual({ tone: 'unpaid', left: 10 })
    const { unmount } = render(<Cell id="billStatus" t={SAMPLES[3]} />)
    expect(screen.getByTestId('cell')).toHaveTextContent(/Partly settled.*750.*left/)
    unmount()
    render(<Cell id="billStatus" t={SAMPLES[4]} />)
    expect(screen.getByTestId('cell')).toHaveTextContent('Settled')
  })

  it('does not repeat the memo under the description when a Notes column is shown', () => {
    const memo = SAMPLES[1]
    const { unmount } = render(<Cell id="description" t={memo} />)
    expect(screen.getByTestId('cell')).toHaveTextContent('lunch')
    unmount()
    render(<Cell id="description" t={memo} showsNotes />)
    expect(screen.getByTestId('cell')).not.toHaveTextContent('lunch')
  })

  it('puts a long note on one line with the whole text on hover when the column has a set width', () => {
    render(<Cell id="notes" t={SAMPLES[1]} fixed />)
    const note = screen.getByTitle('lunch with the team')
    expect(note).toHaveTextContent('lunch with the team')
    expect(note.className).toContain('truncate')
  })
})

// ---------------------------------------------------------------------------------------------- the table

const money = (points: number) => ({ points, major: String(points), currency: 'INR' })
const apiTxn = (t: Transaction) => ({ ...t, amount: t.amount })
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
    const items = SAMPLES.slice(0, 5).map(apiTxn)
    const bodies: Record<string, unknown> = {
      '/transactions': { items, total: items.length, limit: 12, offset: 0 },
      '/accounts': [{ id: 1, name: 'Everyday Bank', accountType: 'bank', currencyCode: 'INR', isActive: true }, { id: 2, name: 'Savings', accountType: 'bank', currencyCode: 'INR', isActive: true }],
      '/categories': [{ id: 3, name: 'Food', parentId: null, color: '#aabbcc', kind: 'expense', isActive: true }],
      '/friends': [{ id: 5, name: 'Ravi' }, { id: 6, name: 'Meera' }],
    }
    void money
    return new Response(JSON.stringify(path in bodies ? bodies[path] : []), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const KEY = 'cols.transactions'
const layoutOf = () => usePreferenceStore.getState().entries[KEY]?.data as { order: ColumnId[]; hidden: ColumnId[]; widths: Record<string, number> } | undefined
const saveLayout = (data: unknown) => usePreferenceStore.setState({ entries: { [KEY]: { v: 1, data } } })
const headers = () => within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.getAttribute('aria-label') ?? '').filter(Boolean)

function renderTable() {
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <TransactionTable viewKey="view.transactions" allowedTypes={['income', 'expense', 'transfer', 'split', 'fronted']} title="Transactions" description="d" />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('columns per screen', () => {
  it('Income and Expenses leave out the shared-bill columns; Transfers also the category', () => {
    const ids = (k: string) => availableColumnIds(k)
    for (const k of ['view.income', 'view.expenses']) {
      expect(ids(k)).not.toContain('friend'); expect(ids(k)).not.toContain('yourShare'); expect(ids(k)).not.toContain('billStatus'); expect(ids(k)).toContain('category')
    }
    expect(ids('view.transfers')).not.toContain('category')
    expect(ids('view.transactions')).toHaveLength(COLUMNS.length)
    expect(ids('view.shared')).toHaveLength(COLUMNS.length)
  })

  it('moving a shown column swaps it with the next shown one, whatever is hidden between', () => {
    const layout = { ...defaultColumnLayout() } // hidden: friend, notes, yourShare, billStatus, currency
    const all = availableColumnIds('view.transactions')
    const moved = moveShown(layout, all, 'tags', 3) // before account
    expect(visibleColumns(moved).map((c) => c.id)).toEqual(['date', 'description', 'type', 'tags', 'category', 'account', 'amount'])
    expect(moved.order.filter((id) => layout.hidden.includes(id))).toEqual(layout.order.filter((id) => layout.hidden.includes(id))) // hidden keep their order
    expect(moveShown(layout, all, 'date', 0)).toBe(layout)
    expect(menuGroups(layout, all).off).toEqual(['friend', 'notes', 'yourShare', 'billStatus', 'currency'])
  })

  it('the Expenses screen does not offer Friend, Your share or Bill status in its menu', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <MemoryRouter>
            <TransactionTable viewKey="view.expenses" allowedTypes={['expense']} title="Expenses" description="d" />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    )
    await screen.findByText('A income')
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    const list = await screen.findByRole('list', { name: 'Columns' })
    const names = within(list).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'))
    expect(names).toEqual(['Date', 'Description', 'Type', 'Category', 'Account', 'Tags', 'Amount', 'Notes', 'Currency'])
  })
})

describe('the table with a column layout', () => {
  it('shows today\'s columns until the user changes them', async () => {
    renderTable()
    await screen.findByText('A income')
    expect(headers()).toEqual(['Date', 'Description', 'Type', 'Category', 'Account', 'Tags', 'Amount'])
    expect(screen.getByRole('table').className).not.toContain('table-fixed') // sizes itself, as before
  })

  it('draws the saved order and leaves out hidden columns, with the new ones when chosen', async () => {
    saveLayout({ ...defaultColumnLayout(), order: ['description', 'amount', 'friend', 'billStatus', 'date', 'type', 'category', 'account', 'notes', 'tags', 'yourShare', 'currency'],
      hidden: ['type', 'category', 'account', 'tags', 'notes', 'yourShare', 'currency'], widths: {} })
    renderTable()
    await screen.findByText('A income')
    expect(headers()).toEqual(['Description', 'Amount', 'Friend', 'Bill status', 'Date'])
    const row = screen.getByText('A split').closest('tr')!
    expect(within(row).getByText(/Ravi, Meera/)).toBeInTheDocument()
    expect(within(row).getByText(/Partly settled/)).toBeInTheDocument()
  })

  it('cuts an unknown or corrupt saved layout back to the default', async () => {
    saveLayout({ order: ['x'], hidden: 'nope', widths: 7 })
    renderTable()
    await screen.findByText('A income')
    expect(headers()).toEqual(['Date', 'Description', 'Type', 'Category', 'Account', 'Tags', 'Amount'])
  })

  it('keeps sorting only on the columns the server can sort', async () => {
    saveLayout({ ...defaultColumnLayout(), hidden: [] })
    renderTable()
    await screen.findByText('A income')
    for (const name of ['Date', 'Description', 'Category', 'Account', 'Amount']) expect(screen.getByRole('columnheader', { name })).toHaveAttribute('aria-sort')
    for (const name of ['Type', 'Friend', 'Notes', 'Tags', 'Your share', 'Bill status', 'Currency']) expect(screen.getByRole('columnheader', { name })).not.toHaveAttribute('aria-sort')
  })

  it('Columns: hide, show and reorder, saved for the screen', async () => {
    const user = userEvent.setup()
    renderTable()
    await screen.findByText('A income')
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    const list = await screen.findByRole('list', { name: 'Columns' })

    await user.click(within(list).getByRole('checkbox', { name: 'Category' }))
    await user.click(within(list).getByRole('checkbox', { name: 'Notes' }))
    await waitFor(() => expect(headers()).toEqual(['Date', 'Description', 'Type', 'Account', 'Notes', 'Tags', 'Amount']))
    expect(layoutOf()!.hidden).toContain('category')
    expect(layoutOf()!.hidden).not.toContain('notes')

    // ticked columns are listed first, in table order; unticked ones follow
    const names = () => within(list).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'))
    expect(names()).toEqual(['Date', 'Description', 'Type', 'Account', 'Notes', 'Tags', 'Amount', 'Category', 'Friend', 'Your share', 'Bill status', 'Currency'])
    expect(within(list).queryByRole('button', { name: 'Move Category up' })).not.toBeInTheDocument() // hidden ones are not moved

    await user.click(within(list).getByRole('button', { name: 'Move Amount up' }))
    await waitFor(() => expect(headers().slice(-2)).toEqual(['Amount', 'Tags'])) // always a visible change
    await user.click(within(list).getByRole('button', { name: 'Move Date down' }))
    await waitFor(() => expect(headers().slice(0, 2)).toEqual(['Description', 'Date']))
    expect(within(list).getByRole('button', { name: 'Move Date down' })).toBeEnabled()
    expect(within(list).getByRole('button', { name: 'Move Description up' })).toBeDisabled() // already first
  })

  it('every header can be dragged to reorder, and its sort button still sorts', async () => {
    const user = userEvent.setup()
    renderTable()
    await screen.findByText('A income')
    const th = screen.getByRole('columnheader', { name: 'Date' })
    expect(th).toHaveAttribute('aria-roledescription', 'draggable column header')
    await user.click(within(th).getByRole('button')) // a plain click is a sort, not a drag
    expect(th).toHaveAttribute('aria-sort', 'ascending')
    expect(layoutOf()).toBeUndefined()
  })

  it('the required columns cannot be hidden', async () => {
    const user = userEvent.setup()
    renderTable()
    await screen.findByText('A income')
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    const list = await screen.findByRole('list', { name: 'Columns' })
    expect(within(list).getByRole('checkbox', { name: 'Description' })).toBeDisabled()
    expect(within(list).getByRole('checkbox', { name: 'Amount' })).toBeDisabled()
    expect(within(list).getAllByText('Always shown')).toHaveLength(2)
  })

  it('Reset all puts the standard columns back and forgets the saved layout', async () => {
    const user = userEvent.setup()
    saveLayout({ ...defaultColumnLayout(), hidden: ['date', 'type'], widths: {} })
    renderTable()
    await screen.findByText('A income')
    expect(headers()).not.toContain('Date')
    await user.click(screen.getByRole('button', { name: /Columns/ }))
    await user.click(await screen.findByRole('button', { name: 'Reset all' }))
    await waitFor(() => expect(headers()).toEqual(['Date', 'Description', 'Type', 'Category', 'Account', 'Tags', 'Amount']))
    expect(layoutOf()).toBeUndefined()
  })

  it('a hand-sized table uses the saved widths and cuts long text instead of overflowing', async () => {
    saveLayout({ ...defaultColumnLayout(), widths: { date: 130, description: 300, type: 120, category: 180, account: 200, tags: 200, amount: 150 } })
    renderTable()
    await screen.findByText('A income')
    const table = screen.getByRole('table')
    expect(table.className).toContain('table-fixed')
    const widths = Array.from(table.querySelectorAll('col')).map((c) => (c as HTMLElement).style.width)
    expect(widths).toEqual(['130px', '300px', '120px', '180px', '200px', '200px', '150px', ''])
  })

  it('resizing with the keyboard freezes the current widths and saves the change', async () => {
    renderTable()
    await screen.findByText('A income')
    const handle = screen.getByRole('separator', { name: 'Resize Category column' })
    handle.focus()
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    await waitFor(() => expect(layoutOf()?.widths).toBeDefined())
    const widths = layoutOf()!.widths
    expect(Object.keys(widths).sort()).toEqual(['account', 'amount', 'category', 'date', 'description', 'tags', 'type'])
    expect(screen.getByRole('table').className).toContain('table-fixed')
    const before = widths.category
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Category column' }), { key: 'ArrowLeft', shiftKey: true })
    await waitFor(() => expect(layoutOf()!.widths.category).toBeLessThan(before))
    expect(layoutOf()!.widths.category).toBeGreaterThanOrEqual(columnDef('category').minWidth)
  })

  it('double-clicking an edge puts that column back to its standard width, and Reset widths returns to automatic sizing', async () => {
    const user = userEvent.setup()
    saveLayout({ ...defaultColumnLayout(), widths: { date: 130, description: 300, type: 120, category: 400, account: 200, tags: 200, amount: 150 } })
    renderTable()
    await screen.findByText('A income')
    fireEvent.doubleClick(screen.getByRole('separator', { name: 'Resize Category column' }))
    await waitFor(() => expect(layoutOf()!.widths.category).toBe(columnDef('category').defaultWidth))
    await user.click(screen.getByRole('button', { name: /Columns/ }))
    await user.click(await screen.findByRole('button', { name: 'Reset widths' }))
    await waitFor(() => expect(screen.getByRole('table').className).not.toContain('table-fixed'))
    expect(layoutOf()!.widths).toEqual({})
  })

  it('leaves the phone list as it is: no Columns button, and the layout does not apply', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }))
    saveLayout({ ...defaultColumnLayout(), hidden: ['date', 'type'], widths: {} })
    renderTable()
    await screen.findByText('A income')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Transactions' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Columns/ })).not.toBeInTheDocument()
  })
})
