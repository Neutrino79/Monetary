/** Settling by bill: the settle-together form, the Connect screen, the add-time offer, linking old payments, and the delete-with-payments prompt. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { SettleForm } from '@/components/domain/SettleForm'
import { ConnectBills } from '@/components/domain/ConnectBills'
import { ConnectOffer } from '@/components/domain/ConnectOffer'
import { LinkPaymentsDialog } from '@/components/domain/LinkPaymentsDialog'
import { TxnDetailDrawer } from '@/components/domain/TxnDetailDrawer'
import { ToastProvider } from '@/components/ui/Toast'
import { useAuthStore } from '@/store/authStore'
import { queryClient } from '@/lib/queryClient'
import type { Friend, Transaction, User } from '@/types'

const owner: User = {
  id: 1, name: 'Asha', email: 'a@example.com', isSuperuser: true, timezone: 'UTC', homeCurrencyCode: 'INR',
  ledgerMode: 'DIRECT', securityQuestionId: 1, createdAt: 'x', updatedAt: 'x',
}
const rahul: Friend = { id: 11, name: 'Rahul', email: 'r@example.com', phone: null, dueAccountId: 21, createdAt: 'x', color: '#888' } as unknown as Friend
const money = (points: number) => ({ points, major: `INR ${(points / 100).toFixed(2)}`, currency: 'INR' })
const bill = (entryId: number, description: string, date: string, direction: string, amount: number, remaining = amount) => ({
  entryId, friendId: 11, type: direction === 'they_owe_you' ? 'split' : 'fronted', direction, description, date, currency: 'INR', categoryId: 7,
  paidFromAccountId: direction === 'they_owe_you' ? 1 : null, paidFromAccountName: direction === 'they_owe_you' ? 'HDFC Savings' : null,
  amount: money(amount), paid: money(amount - remaining), matched: money(0), remaining: money(remaining), status: remaining === amount ? 'unpaid' : 'partial',
})
const txnDto = (over: Record<string, unknown>) => ({
  id: 5, type: 'settlement', description: 'Settlement', memo: null, tags: [], date: '2026-10-10', currency: 'INR', status: 'posted',
  amount: money(10000), accountId: 1, toAccountId: null, categoryId: null, friendId: 11, direction: 'receive', yourShare: null,
  splits: null, refundOfId: null, correctionOf: null, replacedBy: null, createdAt: 'x', updatedAt: 'x', unpaid: null, groupKey: null, ...over,
})

type PlanBody = { items: { billId: number; amount?: string }[]; pairs?: { owedToMeId: number; owedByMeId: number; amount: string }[] }
type FakeBill = ReturnType<typeof bill>
/** A stand-in for the server's planner: oldest-first pairs, then what is left is the net payment. */
function fakePlan(body: PlanBody) {
  const chosen = body.items.map((i) => {
    const b = (bills as FakeBill[]).find((x) => x.entryId === i.billId)!
    return { b, left: i.amount ? Math.round(Number(i.amount) * 100) : b.remaining.points }
  })
  const toMe = chosen.filter((c) => c.b.direction === 'they_owe_you')
  const byMe = chosen.filter((c) => c.b.direction === 'you_owe_them')
  const pairs: { owedToMeId: number; owedByMeId: number; amountPoints: number }[] = []
  if (body.pairs) body.pairs.forEach((p) => pairs.push({ owedToMeId: p.owedToMeId, owedByMeId: p.owedByMeId, amountPoints: Math.round(Number(p.amount) * 100) }))
  else for (const y of byMe) for (const t of toMe) { const take = Math.min(y.left, t.left); if (take > 0) { pairs.push({ owedToMeId: t.b.entryId, owedByMeId: y.b.entryId, amountPoints: take }); y.left -= take; t.left -= take } }
  const rest = (c: (typeof chosen)[number]) => c.left - pairs.filter((p) => p.owedToMeId === c.b.entryId || p.owedByMeId === c.b.entryId).reduce((s, p) => s + p.amountPoints, 0) * (body.pairs ? 1 : 0)
  const allocations = chosen.map((c) => ({ billId: c.b.entryId, amountPoints: rest(c) })).filter((a) => a.amountPoints > 0)
  const sum = (list: typeof chosen) => list.reduce((s, c) => s + c.b.remaining.points * 0 + (body.items.find((i) => i.billId === c.b.entryId)?.amount ? Math.round(Number(body.items.find((i) => i.billId === c.b.entryId)!.amount) * 100) : c.b.remaining.points), 0)
  const paid = allocations.reduce((s, a) => s + a.amountPoints, 0)
  const direction = paid === 0 ? 'none' : toMe.some((c) => allocations.some((a) => a.billId === c.b.entryId)) ? 'receive' : 'pay'
  return { direction, currency: 'INR', amountPoints: paid, owedToMePoints: sum(toMe), owedByMePoints: sum(byMe), pairs, allocations }
}

let calls: { method: string; path: string; body?: Record<string, unknown> }[]
let bills: unknown[]
let unassigned: unknown[]
let matches: unknown[]
let deleteFails: boolean

beforeEach(() => {
  calls = []
  bills = [bill(31, 'Dinner', '2026-09-01', 'they_owe_you', 30000), bill(32, 'Movie', '2026-09-10', 'they_owe_you', 20000), bill(33, 'Taxi', '2026-09-12', 'you_owe_them', 10000)]
  unassigned = []
  matches = []
  deleteFails = false
  localStorage.setItem('emx_token', 'ets_test')
  queryClient.clear()
  useAuthStore.setState({ user: owner, isAuthenticated: true, isHydrating: false, hydrateError: null, sessionExpired: false })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const path = url.pathname.replace(/^\/api\/v0\.5/, '')
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
    if (method !== 'GET') calls.push({ method, path, body })
    if (method === 'DELETE' && deleteFails && !url.searchParams.get('removeLinked')) {
      return json({ detail: 'Payments rest on this bill: INR 100.00 on 2026-10-10.', error_type: 'BillDependencyError', details: { payments: [] } }, 409)
    }
    if (method === 'POST' && path === '/settlements/plan') return json(fakePlan(body as PlanBody))
    if (method === 'POST' && path === '/settlements') return json({ paymentGroup: 'g1', transactions: [txnDto({})] }, 201)
    if (method === 'POST' && path === '/matches') return json({ id: 1, friendId: 11, amount: money(1000), owedToMe: { entryId: 31, description: 'Dinner', date: 'x' }, owedByMe: { entryId: 33, description: 'Taxi', date: 'x' }, locked: false, createdAt: 'x', updatedAt: 'x' }, 201)
    if (method === 'POST' && path.endsWith('/assign')) return json({ paymentGroup: 'g2', transactions: [txnDto({})] })
    if (method !== 'GET') return json({ detail: 'ok' })
    const routes: Record<string, unknown> = {
      '/accounts': [{ id: 1, name: 'HDFC Savings', accountType: 'ASSET', currencyCode: 'INR', isActive: true, subtype: 'bank', creditLimit: null, statementDay: null, balance: money(1000000), createdAt: 'x', updatedAt: 'x' }],
      '/categories': [], '/friends': [rahul], '/friends/balances': [],
      '/friends/11/bills': bills, '/friends/11/matches': matches, '/friends/11/unassigned-payments': unassigned,
    }
    return json(path in routes ? routes[path] : [])
  }))
})
afterEach(() => vi.unstubAllGlobals())

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={queryClient}><ToastProvider><MemoryRouter>{ui}</MemoryRouter></ToastProvider></QueryClientProvider>)

/** Open the "Choose bills" popup from the settle form and tick the named bills, then add them. */
async function choose(user: ReturnType<typeof userEvent.setup>, names: string[]) {
  const dialog = await screen.findByRole('dialog', { name: /Settle up/ })
  await user.click(await within(dialog).findByRole('button', { name: /Choose bills/ }))
  const picker = await screen.findByRole('dialog', { name: /Choose bills/ })
  for (const n of names) await user.click(await within(picker).findByRole('checkbox', { name: `Choose ${n}` }))
  await user.click(within(picker).getByRole('button', { name: /^Add \d+ bill/ }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /Choose bills/ })).toBeNull())
  return dialog
}

describe('settle form', () => {
  it('starts empty with the Record button off and the reason in words', async () => {
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await screen.findByRole('dialog')
    const record = await within(dialog).findByRole('button', { name: /Record payment/ })
    expect(record).toBeDisabled()
    expect(record).toHaveAttribute('title', 'Choose at least one bill.')
    expect(within(dialog).getByText('Choose at least one bill.')).toBeInTheDocument()
  })

  it('picks bills in a popup, then shows the net and the pairing and records pairs and payment together', async () => {
    const user = userEvent.setup()
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await choose(user, ['Dinner', 'Movie', 'Taxi'])
    await waitFor(() => expect(within(dialog).getByText(/Rahul pays you/)).toBeInTheDocument())
    expect(within(dialog).getByText(/Taxi .*is set against Dinner/)).toBeInTheDocument()
    expect(within(dialog).getByText(/pays Dinner .* and Movie/)).toBeInTheDocument()
    const record = within(dialog).getByRole('button', { name: /Record/ })
    await waitFor(() => expect(record).toBeEnabled())
    await user.click(record)
    await waitFor(() => expect(calls.find((c) => c.path === '/settlements')).toBeTruthy())
    expect(calls.find((c) => c.path === '/settlements')!.body).toMatchObject({
      friendId: 11, accountId: 1, allocations: [{ billId: 31, amount: '200.00' }, { billId: 32, amount: '200.00' }],
      matches: [{ owedToMeId: 31, owedByMeId: 33, amount: '100.00' }],
    })
  })

  it('offers Undo after a plain payment and Undo deletes the payments it made', async () => {
    const user = userEvent.setup()
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await choose(user, ['Dinner', 'Movie'])
    const record = within(dialog).getByRole('button', { name: /Record/ })
    await waitFor(() => expect(record).toBeEnabled())
    await user.click(record)
    await user.click(await screen.findByText('Undo', {}, { timeout: 5000 }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/transactions/5']))
    expect(await screen.findByText('Undone.', {}, { timeout: 5000 })).toBeInTheDocument()
  })

  it('offers no Undo when pairs were connected with the payment', async () => {
    const user = userEvent.setup()
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await choose(user, ['Dinner', 'Movie', 'Taxi'])
    const record = within(dialog).getByRole('button', { name: /Record/ })
    await waitFor(() => expect(record).toBeEnabled())
    await user.click(record)
    expect(await screen.findByText('Payment recorded.', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByText('Undo')).toBeNull()
  })

  it('shows where each bill was paid from: the account for a split, the friend for their expense', async () => {
    const user = userEvent.setup()
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await choose(user, ['Dinner', 'Taxi'])
    expect(within(dialog).getAllByText('HDFC Savings').length).toBeGreaterThan(0)
    expect(within(dialog).getByText('Rahul paid')).toBeInTheDocument()
  })

  it('keeps Record off with a reason when an amount is more than what is left', async () => {
    const user = userEvent.setup()
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await choose(user, ['Dinner'])
    const amount = within(dialog).getByRole('textbox', { name: /Amount for Dinner/ })
    await user.clear(amount)
    await user.type(amount, '999')
    const record = within(dialog).getByRole('button', { name: /Record/ })
    expect(record).toBeDisabled()
    expect(record).toHaveAttribute('title', expect.stringMatching(/at most what is left/))
    expect(within(dialog).getByText(/Check the amounts/)).toBeInTheDocument()
    await user.clear(amount)
    await user.type(amount, '120')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /Record/ })).toBeEnabled())
  })

  it('lets a chosen bill be removed again', async () => {
    const user = userEvent.setup()
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await choose(user, ['Dinner', 'Movie'])
    await user.click(within(dialog).getByRole('button', { name: 'Remove Dinner' }))
    expect(within(dialog).queryByRole('textbox', { name: /Amount for Dinner/ })).toBeNull()
    expect(within(dialog).getByRole('textbox', { name: /Amount for Movie/ })).toBeInTheDocument()
  })

  it('folds a long choice into "+N more" so the screen stays on one page', async () => {
    const user = userEvent.setup()
    bills = Array.from({ length: 6 }, (_, i) => bill(40 + i, `Bill ${i + 1}`, `2026-09-0${i + 1}`, 'they_owe_you', 10000))
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await screen.findByRole('dialog')
    await user.click(await within(dialog).findByRole('button', { name: /Choose bills/ }))
    const picker = await screen.findByRole('dialog', { name: /Choose bills/ })
    await user.click(within(picker).getByRole('checkbox', { name: 'Select all owed to you' }))
    await user.click(within(picker).getByRole('button', { name: 'Add 6 bills' }))
    expect(await within(dialog).findByText(/\+2 more bills, show all/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('textbox', { name: /Amount for Bill 6/ })).toBeNull()
    await user.click(within(dialog).getByText(/\+2 more bills, show all/))
    expect(within(dialog).getByRole('textbox', { name: /Amount for Bill 6/ })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Show less' }))
    expect(within(dialog).queryByRole('textbox', { name: /Amount for Bill 6/ })).toBeNull()
    expect(within(dialog).getByText(/\+2 more bills, show all/)).toBeInTheDocument()
  })

  it('lets the pairs be changed by hand in a popup and reset to oldest first', async () => {
    const user = userEvent.setup()
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await choose(user, ['Dinner', 'Movie', 'Taxi'])
    await user.click(await within(dialog).findByRole('button', { name: 'Edit pairs' }))
    const pairs = await screen.findByRole('dialog', { name: 'Edit pairs' })
    await user.click(await within(pairs).findByRole('button', { name: /Remove connection Taxi to Dinner/ }))
    await user.click(within(pairs).getByRole('button', { name: /You owe: Taxi/ }))
    await user.click(within(pairs).getByRole('button', { name: /owes you: Movie/ }))
    await waitFor(() => expect(within(dialog).getByText(/Taxi .*is set against Movie/)).toBeInTheDocument())
    await user.click(within(pairs).getByRole('button', { name: 'Reset to oldest first' }))
    await waitFor(() => expect(within(dialog).getByText(/Taxi .*is set against Dinner/)).toBeInTheDocument())
  })

  it('blocks recording while old payments are unlinked, with the reason shown', async () => {
    unassigned = [txnDto({ id: 9 })]
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/not tied to a bill yet/)
    expect(within(dialog).getByRole('button', { name: /Record/ })).toBeDisabled()
  })
})

describe('choose bills popup', () => {
  async function open() {
    const user = userEvent.setup()
    bills = [...(bills as ReturnType<typeof bill>[]), bill(34, 'Hotel', '2026-09-20', 'they_owe_you', 40000), bill(35, 'Fuel', '2026-09-22', 'you_owe_them', 15000)]
    wrap(<SettleForm friend={rahul} open onOpenChange={() => {}} />)
    const dialog = await screen.findByRole('dialog')
    await user.click(await within(dialog).findByRole('button', { name: /Choose bills/ }))
    return { user, picker: await screen.findByRole('dialog', { name: /Choose bills/ }) }
  }

  it('searches and filters the list', async () => {
    const { user, picker } = await open()
    await user.type(within(picker).getByRole('textbox', { name: 'Search bills' }), 'hot')
    expect(within(picker).getByRole('checkbox', { name: 'Choose Hotel' })).toBeInTheDocument()
    expect(within(picker).queryByRole('checkbox', { name: 'Choose Dinner' })).toBeNull()
    await user.clear(within(picker).getByRole('textbox', { name: 'Search bills' }))
    await user.click(within(picker).getByRole('button', { name: 'You owe' }))
    expect(within(picker).queryByRole('checkbox', { name: 'Choose Dinner' })).toBeNull()
    expect(within(picker).getByRole('checkbox', { name: 'Choose Fuel' })).toBeInTheDocument()
  })

  it('counts what is selected and has no quick-pick bar', async () => {
    const { user, picker } = await open()
    expect(within(picker).queryByRole('textbox', { name: 'Quick pick amount' })).toBeNull()
    await user.click(within(picker).getByRole('checkbox', { name: 'Choose Dinner' }))
    await user.click(within(picker).getByRole('checkbox', { name: 'Choose Movie' }))
    expect(within(picker).getByText('2 selected')).toBeInTheDocument()
    expect(within(picker).getByRole('checkbox', { name: 'Choose Hotel' })).not.toBeChecked()
  })

  it('shows each bill with its paid-from account and keeps Done off until something is ticked', async () => {
    const { picker } = await open()
    expect(within(picker).getAllByText('HDFC Savings').length).toBeGreaterThan(0)
    expect(within(picker).getAllByText('Rahul paid').length).toBe(2)
    expect(within(picker).getByRole('button', { name: 'Done' })).toBeDisabled()
  })
})

describe('connect screen', () => {
  it('connects a bill they owe you with one you owe them in two taps', async () => {
    const user = userEvent.setup()
    wrap(<ConnectBills friend={rahul} open onOpenChange={() => {}} />)
    await user.click(await screen.findByRole('button', { name: /owes you: Dinner/ }))
    await user.click(screen.getByRole('button', { name: /You owe: Taxi/ }))
    await waitFor(() => expect(calls.find((c) => c.path === '/matches')).toBeTruthy())
    expect(calls.find((c) => c.path === '/matches')!.body).toMatchObject({ friendId: 11, owedToMeId: 31, owedByMeId: 33, amount: '100.00' })
  })

  it('shows a locked connection with its explanation and no way to change or remove it', async () => {
    matches = [{ id: 7, friendId: 11, amount: money(5000), owedToMe: { entryId: 31, description: 'Dinner', date: 'x' }, owedByMe: { entryId: 33, description: 'Taxi', date: 'x' }, locked: true, createdAt: 'x', updatedAt: 'x' }]
    wrap(<ConnectBills friend={rahul} open onOpenChange={() => {}} />)
    const remove = await screen.findByRole('button', { name: /Remove connection Taxi to Dinner/ })
    expect(remove).toBeDisabled()
    expect(remove).toHaveAttribute('title', expect.stringMatching(/payment rests on this connection/))
    expect(screen.getByRole('textbox', { name: /Amount connected/ })).toBeDisabled()
    expect(screen.getByText(/A payment rests on this/)).toBeInTheDocument()
  })
})

describe('add-time offer', () => {
  const offer = (over: Partial<React.ComponentProps<typeof ConnectOffer>> = {}) => {
    const seen: Record<number, string>[] = []
    const ui = (value: Record<number, string>) => (
      <ConnectOffer friend={rahul} wanted="they_owe_you" billAmount={150} value={value} onChange={(v) => seen.push(v)} {...over} />
    )
    return { seen, ui }
  }

  it('is one short card; Choose bills opens the popup with the friend’s bills the other way and fills in the amount', async () => {
    const user = userEvent.setup()
    const { seen, ui } = offer()
    wrap(ui({}))
    expect(await screen.findByText(/Net this against something Rahul owes you\?/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Choose bills' }))
    const picker = await screen.findByRole('dialog', { name: /Choose bills to net against/ })
    expect(within(picker).queryByRole('checkbox', { name: 'Choose Taxi' })).toBeNull() // only what Rahul owes you
    await user.click(within(picker).getByRole('checkbox', { name: 'Choose Dinner' }))
    await user.click(within(picker).getByRole('button', { name: 'Add 1 bill' }))
    expect(seen.at(-1)).toEqual({ 31: '150.00' })
  })

  it('shows the chosen bills as tags with the effect on the new bill', async () => {
    const { ui } = offer()
    wrap(ui({ 31: '100.00' }))
    expect(await screen.findByRole('textbox', { name: /Amount to connect to Dinner/ })).toHaveValue('100.00')
    expect(screen.getByText(/you will owe Rahul/)).toBeInTheDocument()
  })

  it('warns when the connected amounts are more than the bill', async () => {
    const { ui } = offer()
    wrap(ui({ 31: '100.00', 32: '100.00' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/more than this bill/)
  })

  it('keeps Choose bills off until the amount is entered', async () => {
    const { ui } = offer({ billAmount: 0 })
    wrap(ui({}))
    const choose = await screen.findByRole('button', { name: 'Choose bills' })
    expect(choose).toBeDisabled()
    expect(choose).toHaveAttribute('title', 'Enter the amount first.')
  })

  it('is hidden when there is nothing to connect to', async () => {
    bills = [bill(33, 'Taxi', '2026-09-12', 'you_owe_them', 10000)]
    const { ui } = offer()
    wrap(ui({}))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByTestId('connect-offer')).toBeNull()
  })
})

describe('linking an earlier payment', () => {
  it('ties it to the bills it paid, with amounts that add up to the payment', async () => {
    const user = userEvent.setup()
    unassigned = [txnDto({ id: 9, amount: money(10000) })]
    wrap(<LinkPaymentsDialog friend={rahul} open onOpenChange={() => {}} />)
    await user.click(await screen.findByRole('checkbox', { name: /Paid Dinner/ }))
    expect(screen.getByRole('textbox', { name: /Amount for Dinner/ })).toHaveValue('100.00')
    await user.click(screen.getByRole('button', { name: 'Link payment' }))
    await waitFor(() => expect(calls.find((c) => c.path === '/settlements/9/assign')).toBeTruthy())
    expect(calls.find((c) => c.path === '/settlements/9/assign')!.body).toEqual({ allocations: [{ billId: 31, amount: '100.00' }] })
  })
})

describe('deleting a bill with payments', () => {
  const split: Transaction = {
    id: 31, type: 'split', description: 'Dinner', memo: null, tags: [], date: '2026-09-01', currency: 'INR', status: 'posted', createdAt: 'x', updatedAt: 'x',
    amount: 500, accountId: 1, categoryId: 7, yourShare: 200, splits: [{ friendId: 11, share: 300 }],
    bill: [{ friendId: 11, amount: 300, paid: 100, matched: 0, remaining: 200, status: 'partial' }],
  }

  it('shows paid / left, and deletes the payments too only after an explicit OK', async () => {
    const user = userEvent.setup()
    deleteFails = true
    wrap(<TxnDetailDrawer txn={split} open onOpenChange={() => {}} />)
    expect(await screen.findByText('Partly settled')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /200\.00 left/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await user.click((await screen.findAllByRole('button', { name: 'Delete' })).at(-1)!) // the confirm button of the dialog
    expect(await screen.findByText('Payments rest on this bill')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete payments and bill' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2))
  })
})
