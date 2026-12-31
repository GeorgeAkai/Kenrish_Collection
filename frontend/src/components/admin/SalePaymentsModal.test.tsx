import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/lib/axios'
import type { Sale } from '@/lib/types'
import SalePaymentsModal from './SalePaymentsModal'

vi.mock('@/lib/axios', () => ({ default: { post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))

const layaway: Sale = {
  id: 4, item_name: 'Leather Jacket', item_type: 'clothes', quantity: 1, unit_price: '6000.00', total_amount: '6000.00',
  customer_name: 'Mercy', customer_phone: '0712345678', payment_method: 'cash',
  amount_paid: '2000.00', balance: '4000.00', collected: false, collected_at: null, cancelled_at: null,
  payments: [{ id: 11, amount: '2000.00', method: 'cash', paid_at: '2026-12-20T09:00:00Z', note: 'deposit', created_by_username: 'admin' }],
  created_at: '2026-12-20T09:00:00Z', created_by_username: 'admin', edited: false, edit_count: 0,
}

beforeEach(() => {
  for (const fn of [api.post, api.patch, api.delete]) vi.mocked(fn).mockReset()
})

describe('SalePaymentsModal', () => {
  it('shows total, paid and balance, the payments so far, and that the item is still set aside', () => {
    render(<SalePaymentsModal sale={layaway} onClose={vi.fn()} onChanged={vi.fn()} />)
    const summary = screen.getByRole('region', { name: /summary/i })
    expect(within(summary).getByText(/6,000/)).toBeInTheDocument()
    expect(within(summary).getByText(/4,000/)).toBeInTheDocument()
    expect(screen.getByText('· deposit')).toBeInTheDocument()
    expect(screen.getAllByText('Not collected').length).toBeGreaterThan(0)
  })

  it('records an installment, pre-filled with the balance, and shows the updated sale', async () => {
    const after = { ...layaway, amount_paid: '3500.00', balance: '2500.00' }
    vi.mocked(api.post).mockResolvedValue({ data: after })
    const onChanged = vi.fn()
    render(<SalePaymentsModal sale={layaway} onClose={vi.fn()} onChanged={onChanged} />)
    const add = screen.getByRole('region', { name: /add a payment/i })
    expect(within(add).getByLabelText(/amount/i)).toHaveValue(4000)
    await userEvent.clear(within(add).getByLabelText(/amount/i))
    await userEvent.type(within(add).getByLabelText(/amount/i), '1500')
    await userEvent.type(within(add).getByLabelText(/note/i), 'QK12ABC')
    await userEvent.click(within(add).getByRole('button', { name: /record payment/i }))

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/inventory/sales/4/payments/', expect.objectContaining({
      amount: '1500', method: 'mpesa', note: 'QK12ABC',
    })))
    expect(onChanged).toHaveBeenCalledWith(after)
    expect(within(screen.getByRole('region', { name: /summary/i })).getByText(/2,500/)).toBeInTheDocument()
  })

  it('corrects a payment typed in wrong', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: layaway })
    render(<SalePaymentsModal sale={layaway} onClose={vi.fn()} onChanged={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /edit payment of 2000/i }))
    const amount = screen.getByLabelText(/amount/i)
    await userEvent.clear(amount)
    await userEvent.type(amount, '2500')
    await userEvent.selectOptions(screen.getByLabelText(/paid by/i), 'mpesa')
    await userEvent.click(screen.getByRole('button', { name: /save payment/i }))
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/inventory/sales/4/payments/11/',
      expect.objectContaining({ amount: '2500', method: 'mpesa' })))
  })

  it('removes a payment after confirming', async () => {
    vi.mocked(api.delete).mockResolvedValue({ data: { ...layaway, amount_paid: '0.00', balance: '6000.00', payments: [] } })
    render(<SalePaymentsModal sale={layaway} onClose={vi.fn()} onChanged={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /remove payment of 2000/i }))
    await userEvent.click(screen.getByRole('button', { name: /^remove$/i }))
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/admin/inventory/sales/4/payments/11/'))
    expect(await screen.findByText(/nothing paid yet/i)).toBeInTheDocument()
  })

  it('marks the item collected', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ...layaway, collected: true, collected_at: '2026-12-30T10:00:00Z' } })
    render(<SalePaymentsModal sale={layaway} onClose={vi.fn()} onChanged={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /customer has collected/i }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/inventory/sales/4/collect/', { collected: true }))
    expect(await screen.findByText(/^Collected /)).toBeInTheDocument()
  })

  it('cancels the sale, asking whether the deposit was refunded', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ...layaway, cancelled_at: '2026-12-30T10:00:00Z' } })
    render(<SalePaymentsModal sale={layaway} onClose={vi.fn()} onChanged={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /cancel this sale/i }))
    await userEvent.click(screen.getByLabelText(/refunded to the customer/i))
    await userEvent.click(screen.getByRole('button', { name: /^cancel sale$/i }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/inventory/sales/4/cancel/', { refund: true }))
    expect(await screen.findByText(/stock was returned/i)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /add a payment/i })).not.toBeInTheDocument()
  })

  it('shows the server\'s reason when a payment is refused', async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { data: { detail: 'Only KES 4,000.00 is still owed on this sale.' } } })
    render(<SalePaymentsModal sale={layaway} onClose={vi.fn()} onChanged={vi.fn()} />)
    await userEvent.click(within(screen.getByRole('region', { name: /add a payment/i })).getByRole('button', { name: /record payment/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('still owed')
  })
})
