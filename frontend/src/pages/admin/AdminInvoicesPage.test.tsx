import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/lib/axios'
import { LOGO_URL } from '@/lib/brand'
import { SHOP_PHONE } from '@/lib/stores'
import { appQueryClient } from '@/lib/queryClient'
import type { Invoice } from '@/lib/types'
import AdminInvoicesPage from './AdminInvoicesPage'

vi.mock('@/lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const invoice: Invoice = {
  id: 1, invoice_number: 'KRC-20261230-0001', customer_name: 'Mercy', customer_phone: '0712345678',
  created_at: '2026-12-30T09:00:00Z', grand_total: '8500.00', created_by_username: 'admin',
  items: [
    { id: 1, item_type: 'clothes', item_name: 'Leather Jacket', category: 'Clothes · Women', quantity: 1, unit_price: '6000.00', subtotal: '6000.00' },
    { id: 2, item_type: 'service', item_name: 'Hairdressing', category: 'Salon service', quantity: 1, unit_price: '2500.00', subtotal: '2500.00' },
  ],
}

beforeEach(() => {
  appQueryClient.clear()
  vi.mocked(api.post).mockReset().mockResolvedValue({ data: invoice })
  vi.mocked(api.get).mockReset().mockImplementation(async (url: string) => {
    if (url === '/admin/invoices/') return { data: [invoice] }
    if (url === '/admin/invoices/1/') return { data: invoice }
    if (url === '/admin/services/') return { data: [{ id: 7, name: 'Hairdressing', price: null, price_from: '2500.00', price_to: null }] }
    return { data: [] }
  })
})

describe('AdminInvoicesPage', () => {
  it('shows the invoice with the shop logo, contact details and each line\'s category', async () => {
    render(<AdminInvoicesPage />)
    await userEvent.click((await screen.findAllByRole('button', { name: /view \/ print/i }))[0])
    const logo = await screen.findByRole('img', { name: 'Kenrish Collection' })
    expect(logo).toHaveAttribute('src', LOGO_URL)
    expect(screen.getByText(`Tel: ${SHOP_PHONE}`)).toBeInTheDocument()
    const row = screen.getByText('Leather Jacket').closest('tr')!
    expect(within(row).getByText('Clothes · Women')).toBeInTheDocument()
    expect(screen.getByText('Salon service')).toBeInTheDocument()
  })

  it('can bill a salon service, pre-filling its price', async () => {
    render(<AdminInvoicesPage />)
    await screen.findAllByText('KRC-20261230-0001')
    await userEvent.click(screen.getByRole('button', { name: /create invoice/i }))
    await userEvent.type(screen.getAllByRole('textbox')[0], 'Mercy')
    await userEvent.selectOptions(screen.getByLabelText('Line 1 type'), 'service')
    await waitFor(() => expect(within(screen.getByLabelText('Line 1 item')).getByRole('option', { name: 'Hairdressing' })).toBeInTheDocument())
    await userEvent.selectOptions(screen.getByLabelText('Line 1 item'), '7')
    await userEvent.click(screen.getAllByRole('button', { name: /^create invoice$/i }).at(-1)!)
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/invoices/', expect.objectContaining({
      items: [{ item_type: 'service', item_id: 7, quantity: 1, unit_price: 2500 }],
    })))
  })
})
