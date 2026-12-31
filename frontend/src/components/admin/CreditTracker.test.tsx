import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import api from '@/lib/axios'
import { appQueryClient } from '@/lib/queryClient'
import CreditTracker, { type CreditSummary } from './CreditTracker'

vi.mock('@/lib/axios', () => ({ default: { get: vi.fn() } }))

const summary = (over: Partial<CreditSummary> = {}): CreditSummary => ({
  sold: '18000.00', paid: '8000.00', unpaid: '10000.00', unpaid_sales: 2, unpaid_nothing_paid: 1, total_owed: '10000.00',
  debtors: [
    { ref: 'customer:4', name: 'Mercy', phone: '+254712345678', owed: '6000.00', sales: 1, oldest: '2026-11-01', items: ['Leather Jacket'] },
    { ref: null, name: 'Akinyi', phone: '', owed: '4000.00', sales: 1, oldest: '2026-12-20', items: ['Tote'] },
  ],
  ...over,
})

beforeEach(() => appQueryClient.clear())

const renderTracker = (shop?: 'beauty' | 'fashion') => render(
  <QueryClientProvider client={appQueryClient}>
    <MemoryRouter><CreditTracker period="month" shop={shop} panel="" heading="mb-4" /></MemoryRouter>
  </QueryClientProvider>,
)

it('shows sold, paid and unpaid for the period, and who owes, linked to their profile', async () => {
  vi.mocked(api.get).mockResolvedValue({ data: summary() })
  renderTracker('fashion')
  const box = await screen.findByRole('region', { name: /paid vs unpaid/i })
  expect(await within(box).findByText(/KES\s?18,000/)).toBeInTheDocument()
  expect(within(box).getByText(/44% of sales/)).toBeInTheDocument()
  expect(within(box).getByText(/2 sales, 1 with nothing paid/)).toBeInTheDocument()
  expect(within(box).getByRole('img', { name: '44% paid, 56% unpaid' })).toBeInTheDocument()
  expect(within(box).getByRole('link', { name: /mercy/i })).toHaveAttribute('href', '/admin/customers/customer/4')
  expect(within(box).getByText('Akinyi')).toBeInTheDocument()          // no customer record: listed, not linked
  expect(within(box).getByRole('link', { name: /credit & installments/i })).toHaveAttribute('href', '/admin/fashion/inventory/balances')
  expect(api.get).toHaveBeenCalledWith('/admin/analytics/credit/', expect.objectContaining({ params: { period: 'month', shop: 'fashion' } }))
})

it('says so when everyone has paid', async () => {
  vi.mocked(api.get).mockResolvedValue({ data: summary({ paid: '18000.00', unpaid: '0.00', unpaid_sales: 0, unpaid_nothing_paid: 0, total_owed: '0.00', debtors: [] }) })
  renderTracker()
  expect(await screen.findByText(/everyone has paid in full/i)).toBeInTheDocument()
})
