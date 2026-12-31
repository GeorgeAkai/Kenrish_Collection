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
