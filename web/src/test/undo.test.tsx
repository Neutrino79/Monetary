/** Undo after a delete: offered for a plain expense, income or transfer, not for records tied to others. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { TxnDetailDrawer } from '@/components/domain/TxnDetailDrawer'
import { ToastProvider } from '@/components/ui/Toast'
import { useAuthStore } from '@/store/authStore'
import { queryClient } from '@/lib/queryClient'
import { inputFromTransaction, isUndoable, patchFromTransaction } from '@/lib/utils/undo'
import type { Transaction, User } from '@/types'

const owner: User = {
  id: 1, name: 'Asha', email: 'a@example.com', isSuperuser: true, timezone: 'UTC', homeCurrencyCode: 'INR',
  ledgerMode: 'DIRECT', securityQuestionId: 1, createdAt: 'x', updatedAt: 'x',
}
const money = (rupees: number) => ({ points: Math.round(rupees * 100), major: `INR ${rupees.toFixed(2)}`, currency: 'INR' })

const account = (id: number, name: string) => ({ id, name, accountType: 'ASSET', currencyCode: 'INR', isActive: true, subtype: 'bank', creditLimit: null, statementDay: null, balance: money(10000), createdAt: 'x', updatedAt: 'x' })
const routes: Record<string, unknown> = {
  '/accounts': [account(1, 'HDFC Savings'), account(2, 'Cash wallet')],
  '/categories': [{ id: 7, name: 'Shopping', accountType: 'EXPENSE', currencyCode: 'INR', parentId: null, budgetLimit: null, color: null, isActive: true, createdAt: 'x', updatedAt: 'x' }],
}

const dto = (over: Record<string, unknown>) => ({
  id: 5, type: 'expense', description: 'Headphones and case', memo: null, tags: [], date: '2026-10-10', currency: 'INR', status: 'posted',
  amount: money(500), accountId: 1, toAccountId: null, categoryId: 7, friendId: null, direction: null, yourShare: null,
  splits: null, refundOfId: null, correctionOf: null, replacedBy: null, createdAt: 'x', updatedAt: 'x', unpaid: null, groupKey: null,
  ...over,
})
const purchaseDto = dto({})
const refundDto = (id: number, rupees: number, date = '2026-10-12') =>
  dto({ id, type: 'refund', description: 'Refund — Headphones and case', amount: money(rupees), refundOfId: 5, date })

const purchase: Transaction = {
  id: 5, type: 'expense', description: 'Headphones and case', memo: null, tags: [], date: '2026-10-10', currency: 'INR',
  status: 'posted', createdAt: 'x', updatedAt: 'x', amount: 500, accountId: 1, categoryId: 7,
}

let refundDtos: unknown[]
let posted: Record<string, unknown>[]
let patched: { path: string; body: Record<string, unknown> }[]
let deleted: string[]
let postFails = false

beforeEach(() => {
  refundDtos = []
  posted = []
  patched = []
  deleted = []
  postFails = false
  localStorage.setItem('emx_token', 'ets_test')
  queryClient.clear()
  // The stub has no dashboard report; do not let that retry for seconds after each change.
  queryClient.setDefaultOptions({ queries: { retry: false } })
  useAuthStore.setState({ user: owner, isAuthenticated: true, isHydrating: false, hydrateError: null, sessionExpired: false })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const path = url.pathname.replace(/^\/api\/v0\.5/, '')
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
    if (init?.method === 'POST' && path === '/transactions' && postFails) return json({ detail: 'That account is archived.' }, 409)
    if (init?.method === 'POST' && path === '/transactions') {
      posted.push(JSON.parse(String(init.body)))
      return json(refundDto(9, 300), 201)
    }
    if (init?.method === 'PATCH') {
      patched.push({ path, body: JSON.parse(String(init.body)) })
      return json(refundDto(8, 250))
    }
    if (init?.method === 'DELETE') {
      deleted.push(path)
      return json({ detail: 'deleted' })
    }
    if (path === '/transactions') {
      const wantsRefunds = [...url.searchParams.keys()].some((k) => /refund/i.test(k))
      const items = wantsRefunds ? refundDtos : []
      return json({ items, total: items.length, limit: 200, offset: 0 })
    }
    if (path === '/transactions/5') return json(purchaseDto)
    const refund = (refundDtos as { id: number }[]).find((r) => path === `/transactions/${r.id}`)
    if (refund) return json(refund)
    return json(path in routes ? routes[path] : [])
  }))
})
afterEach(() => vi.unstubAllGlobals())

function open(txn: Transaction = purchase, parent?: { label: string; onCloseAll: () => void }) {
  const onOpenChange = vi.fn()
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter>
          <TxnDetailDrawer txn={txn} open onOpenChange={onOpenChange} parent={parent} />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  )
  return onOpenChange
}


describe('undo helpers', () => {
  it('only a posted income, expense or transfer can be undone', () => {
    for (const type of ['income', 'expense', 'transfer'] as const) expect(isUndoable({ type, status: 'posted' })).toBe(true)
    for (const type of ['split', 'fronted', 'settlement', 'refund'] as const) expect(isUndoable({ type, status: 'posted' })).toBe(false)
    expect(isUndoable({ type: 'expense', status: 'voided' as never })).toBe(false)
  })

  it('rebuilds a create input and an edit patch from what was there', () => {
    const t = { ...purchase, memo: 'warranty', tags: ['gear'] }
    expect(inputFromTransaction(t)).toMatchObject({ type: 'expense', description: 'Headphones and case', amount: 500, accountId: 1, categoryId: 7, memo: 'warranty', tags: ['gear'] })
    const patch = patchFromTransaction(t)
    expect(patch).not.toHaveProperty('type')
    expect(patch).toMatchObject({ description: 'Headphones and case', amount: 500, date: '2026-10-10' })
  })
})

describe('Undo after deleting', () => {
  it('offers Undo for a plain expense, and Undo adds it back', async () => {
    open()
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: /Delete this/ })
    await u.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deleted).toEqual(['/transactions/5']))
    await u.click(await screen.findByText('Undo', {}, { timeout: 5000 }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toMatchObject({ type: 'expense', description: 'Headphones and case', accountId: 1, categoryId: 7, date: '2026-10-10' })
    expect(await screen.findByText('Undone.', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('says so when Undo cannot put it back', async () => {
    postFails = true
    open()
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: /Delete this/ })
    await u.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await u.click(await screen.findByText('Undo', {}, { timeout: 5000 }))
    expect(await screen.findByText(/Couldn't undo: That account is archived\./, {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('does not offer Undo for a split, whose bills and payments a copy would lose', async () => {
    open({ ...purchase, type: 'split', yourShare: 250, splits: [{ friendId: 3, share: 250 }] })
    const u = userEvent.setup()
    await u.click(await screen.findByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: /Delete this/ })
    await u.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deleted).toEqual(['/transactions/5']))
    expect(await screen.findByText('Transaction deleted.', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByText('Undo')).toBeNull()
  })
})
