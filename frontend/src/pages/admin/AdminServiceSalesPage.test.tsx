import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/lib/axios'
import { ToastProvider } from '@/contexts/ToastContext'
import { appQueryClient } from '@/lib/queryClient'
import { defaultSchedule } from '@/lib/schedule'
import type { Employee, Service } from '@/lib/types'
import AdminServiceSalesPage from './AdminServiceSalesPage'

vi.mock('@/lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))

const when = '2026-10-01T09:00:00Z'
const svc = (id: number, name: string, rate: string | null): Service => ({
  id, name, short_description: '', full_description: '', price: null, price_from: '1000.00', price_to: null, image: null, commission_rate: rate,
})
const emp = (id: number, name: string, pay_type: Employee['pay_type']): Employee => ({
  id, name, phone: '', email: '', start_date: '2026-01-01', end_date: null, monthly_salary: pay_type === 'salary' ? '15000.00' : '0.00',
  pay_type, shop: 'beauty', schedule: defaultSchedule(), off_days: ['sun'], is_active: true, works_today: true, created_at: when,
})

beforeEach(() => {
  appQueryClient.clear()
  vi.mocked(api.post).mockReset().mockResolvedValue({ data: {} })
  vi.mocked(api.get).mockReset().mockImplementation(async (url: string) => {
    if (url === '/admin/service-sales/') return { data: { count: 1, total_amount: '2000.00', results: [{
      id: 1, service: 1, service_name: 'Hairdressing', amount: '2000.00', payment_method: 'cash', payment_method_display: 'Cash',
      customer_name: 'Mercy', customer_phone: '', notes: '', served_at: when, created_by_username: 'admin',
      worker: 5, worker_name: 'Jane', commission_rate: '50.00', commission_amount: '1000.00',
    }] } }
    if (url === '/admin/services/') return { data: [svc(1, 'Hairdressing', '50.00'), svc(2, 'Hair Cuts', '40.00'), svc(3, 'Facial', null)] }
    if (url === '/admin/employees/') return { data: [emp(5, 'Jane', 'commission'), emp(6, 'Mary', 'salary')] }
    if (url === '/admin/commissions/') return { data: [{ worker: 5, name: 'Jane', services: 1, sales_total: '2000.00', commission_total: '1000.00' }] }
    throw new Error(`unexpected GET ${url}`)
  })
})

const renderPage = () => render(<ToastProvider><AdminServiceSalesPage /></ToastProvider>)

describe('AdminServiceSalesPage commission', () => {
  it('shows who did each service and what each commission worker is owed', async () => {
    renderPage()
    const owed = await screen.findByRole('region', { name: /commission owed/i })
    expect(within(owed).getByText('Jane')).toBeInTheDocument()
    expect(within(owed).getAllByText(/1,000/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Commission KES\s?1,000/).length).toBeGreaterThan(0)
  })

  it('previews the commission when a commission worker is picked, and sends the worker', async () => {
    renderPage()
    await screen.findAllByText('Mercy')
    await userEvent.click(screen.getByRole('button', { name: /record sale/i }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^service/i }), '2')            // Hair Cuts, 40%, prefills 1000
    await userEvent.selectOptions(screen.getByLabelText(/done by/i), '5')
    expect(screen.getByText(/Commission: KES\s?400.*\(40%\)/)).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^service/i }), '3')            // Facial has no rate
    expect(screen.getByText(/no commission rate/i)).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText(/done by/i), '6')             // salaried: no preview
    expect(screen.queryByText(/commission rate|Commission:/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/service-sales/', expect.objectContaining({ service: 3, worker: 6 })))
  })

  it('only offers the staff who do the chosen service, and uses their own rate', async () => {
    const jane = { ...emp(5, 'Jane', 'commission'), services: [
      { service: 2, service_name: 'Hair Cuts', standard_rate: '40.00', commission_rate: '45.00' }] }
    const mary = emp(6, 'Mary', 'salary')   // no services listed: can do any service
    const akinyi = { ...emp(7, 'Akinyi', 'commission'), services: [
      { service: 3, service_name: 'Facial', standard_rate: null, commission_rate: '30.00' }] }
    const base = vi.mocked(api.get).getMockImplementation()!
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      url === '/admin/employees/' ? { data: [jane, mary, akinyi] } : base(url))
    renderPage()
    await screen.findAllByText('Mercy')
    await userEvent.click(screen.getByRole('button', { name: /record sale/i }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^service/i }), '2')            // Hair Cuts
    const names = () => within(screen.getByLabelText(/done by/i)).getAllByRole('option').map(o => o.textContent)
    expect(names()).toEqual(['Not recorded', 'Jane (commission)', 'Mary'])
    await userEvent.selectOptions(screen.getByLabelText(/done by/i), '5')
    expect(screen.getByText(/Commission: KES\s?450.*\(45%\)/)).toBeInTheDocument()

    // Switching to a service Jane doesn't do takes her off the sale.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^service/i }), '3')            // Facial
    expect(screen.getByLabelText(/done by/i)).toHaveValue('')
    expect(names()).toEqual(['Not recorded', 'Mary', 'Akinyi (commission)'])
  })
})

describe('AdminServiceSalesPage deposits', () => {
  const owing = {
    id: 2, service: 1, service_name: 'Box Braids', amount: '4000.00', payment_method: 'mpesa', payment_method_display: 'M-Pesa',
    customer_name: 'Akinyi', customer_phone: '0722000111', notes: '', served_at: when, created_by_username: 'admin',
    worker: null, worker_name: '', commission_rate: null, commission_amount: '0.00',
    amount_paid: '1500.00', balance: '2500.00',
    payments: [{ id: 9, amount: '1500.00', method: 'mpesa', paid_at: when, note: '', created_by_username: 'admin' }],
  }
  const withOwing = () => {
    const base = vi.mocked(api.get).getMockImplementation()!
    vi.mocked(api.get).mockImplementation(async (url: string, config?: unknown) =>
      url === '/admin/service-sales/' ? { data: { count: 1, total_amount: '4000.00', results: [owing] } } : base(url, config as never))
  }

  it('records a deposit: sends paid_now and needs a customer', async () => {
    renderPage()
    await screen.findAllByText('Mercy')
    await userEvent.click(screen.getByRole('button', { name: /record sale/i }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^service/i }), '2')            // prefills 1000
    await userEvent.click(screen.getByRole('radio', { name: /deposit/i }))
    await userEvent.type(screen.getByLabelText(/paid now/i), '400')
    expect(screen.getByText(/Still owed: KES\s?600/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))
    expect(await screen.findByText(/who owes the balance/i)).toBeInTheDocument()
    expect(api.post).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText(/^customer/i), 'Akinyi')
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/service-sales/',
      expect.objectContaining({ amount: '1000.00', paid_now: '400', customer_name: 'Akinyi' })))
  })

  it('paid in full sends no paid_now', async () => {
    renderPage()
    await screen.findAllByText('Mercy')
    await userEvent.click(screen.getByRole('button', { name: /record sale/i }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^service/i }), '2')
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(api.post).toHaveBeenCalled())
    expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty('paid_now')
  })

  it('shows what is owed and records the rest from the payments window', async () => {
    withOwing()
    vi.mocked(api.post).mockResolvedValue({ data: { ...owing, amount_paid: '4000.00', balance: '0.00' } })
    renderPage()
    expect((await screen.findAllByText(/Owes KES\s?2,500/)).length).toBeGreaterThan(0)
    await userEvent.click(screen.getAllByRole('button', { name: /^payments$/i })[0])
    const dialog = await screen.findByRole('region', { name: /add a payment/i })
    expect(within(dialog).getByLabelText(/amount/i)).toHaveValue(2500)
    await userEvent.click(within(dialog).getByRole('button', { name: /record payment/i }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/service-sales/2/payments/',
      expect.objectContaining({ amount: '2500', method: 'mpesa' })))
    await waitFor(() => expect(screen.queryByRole('region', { name: /add a payment/i })).not.toBeInTheDocument())
  })

  it('the owing filter asks the server for services with a balance', async () => {
    renderPage()
    await screen.findAllByText('Mercy')
    await userEvent.click(screen.getByRole('checkbox', { name: /still owing/i }))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/admin/service-sales/',
      expect.objectContaining({ params: expect.objectContaining({ owing: '1' }) })))
  })
})
