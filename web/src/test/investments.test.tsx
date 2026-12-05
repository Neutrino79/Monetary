/** Investments page: empty state, the portfolio figures, recording a buy, validation, and the holding detail. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { InvestmentsPage } from '@/pages/InvestmentsPage'
import { ToastProvider } from '@/components/ui/Toast'
import { useAuthStore } from '@/store/authStore'
import { queryClient } from '@/lib/queryClient'
import { percent, signedMoney, isValidDecimal } from '@/components/investments/format'

const money = (points: number) => ({ points, major: `${(points / 100).toFixed(2)}`, currency: 'INR' })
const returns = (over: Record<string, unknown> = {}) => ({
  costHeld: money(500000), value: money(600000), invested: money(500000), realised: money(0), unrealised: money(100000), priced: true, xirr: 0.123, ...over,
})
const holding = { id: 7, platformId: 3, name: 'Index Fund', assetType: 'mutual_fund', symbol: null, units: '100', price: '60', priceDate: '2026-12-01', isActive: true, ...returns() }
const portfolio = {
  currency: 'INR', totals: returns(), cash: money(1500000),
  platforms: [{ id: 3, name: 'Zerodha', cash: money(1500000), holdings: [holding], ...returns() }],
}

let posts: { url: string; body: Record<string, unknown> }[]
let body: unknown
beforeEach(() => {
  posts = []
  body = portfolio
  localStorage.setItem('emx_token', 'ets_test')
  queryClient.clear()
  useAuthStore.setState({ user: { id: 1, name: 'Asha', email: 'a@x.com', isSuperuser: true, timezone: 'UTC', homeCurrencyCode: 'INR', ledgerMode: 'DIRECT', securityQuestionId: 1, createdAt: 'x', updatedAt: 'x' }, isAuthenticated: true, isHydrating: false, hydrateError: null, sessionExpired: false })
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/api\/v0\.5/, '')
    const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
    if (init?.method === 'POST') {
      posts.push({ url: path, body: JSON.parse(String(init.body)) })
      return ok({ id: 1 }, 201)
    }
    if (path === '/investments') return ok(body)
    if (path === '/investments/holdings/7') {
      return ok({
        holding, prices: [{ priceDate: '2026-12-01', price: '60' }],
        lots: [{ id: 11, acquiredOn: '2025-01-10', units: '100', cost: money(500000), remainingUnits: '100', remainingCost: money(500000), buyEntryId: 5 }],
        sales: [{ id: 12, soldOn: '2026-06-01', units: '10', proceeds: money(70000), cost: money(50000), gain: money(20000), parts: [{ lotId: 11, acquiredOn: '2025-01-10', units: '10', cost: money(50000), longTerm: true }] }],
      })
    }
    return ok([])
  }))
})
afterEach(() => vi.unstubAllGlobals())

const renderPage = () =>
  render(<QueryClientProvider client={queryClient}><ToastProvider><MemoryRouter><InvestmentsPage /></MemoryRouter></ToastProvider></QueryClientProvider>)

describe('investments', () => {
  it('formats gains, rates and decimals', () => {
    expect(signedMoney(1000)).toBe('+₹1,000')
    expect(signedMoney(-300)).toBe('−₹300')
    expect(percent(0.1234)).toBe('12.3%')
    expect(percent(-0.05)).toBe('−5.0%')
    expect(percent(null)).toBe('—')
    expect(isValidDecimal('12.345678')).toBe(true)
    for (const bad of ['', '0', '-1', '1.1234567', '1e3', 'x']) expect(isValidDecimal(bad)).toBe(false)
  })

  it('invites you to add a platform when there are none', async () => {
    body = { currency: 'INR', totals: returns({ costHeld: money(0), value: money(0), invested: money(0), unrealised: money(0), xirr: null }), cash: money(0), platforms: [] }
    renderPage()
    expect(await screen.findByText('No investments yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a platform' })).toBeInTheDocument()
  })

  it('shows the portfolio figures and each holding', async () => {
    renderPage()
    const tiles = await screen.findByText('Current value')
    expect(tiles).toBeInTheDocument()
    expect(screen.getAllByText('12.3%').length).toBeGreaterThan(0)
    const row = screen.getByRole('button', { name: 'Index Fund' }).closest('tr')!
    expect(within(row).getByText('100')).toBeInTheDocument()
    expect(within(row).getByText('+₹1,000')).toBeInTheDocument()
    expect(within(row).getByText('Mutual fund')).toBeInTheDocument()
  })

  it('records a buy with the units, amount and date', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Buy' }))
    await user.type(screen.getByLabelText('Units'), '12.5')
    await user.type(screen.getByLabelText('Total paid'), '1250')
    await user.click(screen.getByRole('button', { name: 'Record buy' }))
    await screen.findByText('Buy recorded.')
    expect(posts).toHaveLength(1)
    expect(posts[0].url).toBe('/investments/holdings/7/buy')
    expect(posts[0].body).toMatchObject({ units: '12.5', amount: '1250.00' })
  })

  it('refuses a buy bigger than the cash in the platform and bad units', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Buy' }))
    await user.click(screen.getByRole('button', { name: 'Record buy' }))
    expect(await screen.findByText(/Enter the number of units/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Units'), '1')
    await user.type(screen.getByLabelText('Total paid'), '99999')
    await user.click(screen.getByRole('button', { name: 'Record buy' }))
    expect(await screen.findByText(/Transfer money in first/)).toBeInTheDocument()
    expect(posts).toHaveLength(0)
  })

  it('saves a price', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Price' }))
    await user.type(screen.getByLabelText('Price per unit'), '61.5')
    await user.click(screen.getByRole('button', { name: 'Save price' }))
    await screen.findByText('Price saved.')
    expect(posts[0]).toMatchObject({ url: '/investments/holdings/7/prices', body: { price: '61.5' } })
  })

  it('opens the holding with its buys, sales and price history', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Index Fund' }))
    expect(await screen.findByText('Buys')).toBeInTheDocument()
    expect(screen.getByText('Long-term')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete buy of 100 units' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete sale of 10 units' })).toBeInTheDocument()
    expect(screen.getByText('Price history')).toBeInTheDocument()
  })
})
