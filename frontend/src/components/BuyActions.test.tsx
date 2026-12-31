import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import api from '@/lib/axios'
import { AuthProvider } from '@/contexts/AuthContext'
import { LanguageProvider } from '@/contexts/LanguageContext'
import BuyActions from './BuyActions'

vi.mock('@/lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

const bag = { id: 7, name: 'Leather Tote', price: '2500.00', max_price: null, stock_quantity: 2 }

function LoginProbe() {
  const { state } = useLocation()
  return <p>login page, back to {(state as { from?: string } | null)?.from}</p>
}

function renderBuy(item = bag, { signedIn = true } = {}) {
  if (signedIn) localStorage.setItem('user', JSON.stringify({ id: 1, username: 'amina', email: 'a@x.ke', is_staff: false }))
  return render(
    <MemoryRouter initialEntries={['/handbags/7']}>
      <LanguageProvider>
        <AuthProvider>
          <Routes>
            <Route path="/handbags/:id" element={<BuyActions type="handbag" item={item} />} />
            <Route path="/login" element={<LoginProbe />} />
          </Routes>
        </AuthProvider>
      </LanguageProvider>
    </MemoryRouter>,
  )
}

// Braces matter: a function returned from beforeEach runs as cleanup, and mockReset returns the mock.
beforeEach(() => { vi.mocked(api.post).mockReset() })
afterEach(() => localStorage.clear())

it('WhatsApp link opens a chat with the item name, price and page link typed in', () => {
  renderBuy()
  const link = screen.getByRole('link', { name: /ask on whatsapp/i })
  const url = new URL(link.getAttribute('href')!)
  expect(url.origin + url.pathname).toBe('https://wa.me/254708440390')
  const text = url.searchParams.get('text')!
  expect(text).toContain('Leather Tote')
  expect(text).toContain('2,500')
  expect(text).toContain('/handbags/7')
  expect(link).toHaveAttribute('target', '_blank')
})

it('signed-out customer goes to sign in and is sent back to this item afterwards', () => {
  renderBuy(bag, { signedIn: false })
  fireEvent.click(screen.getByRole('button', { name: /order now/i }))
  expect(screen.getByText('login page, back to /handbags/7')).toBeInTheDocument()
})

it('sold-out item cannot be ordered', () => {
  renderBuy({ ...bag, stock_quantity: 0 })
  expect(screen.getByRole('button', { name: /sold out/i })).toBeDisabled()
})

it('places a one-item order with quantity capped at stock and shows the order number', async () => {
  vi.mocked(api.post).mockResolvedValue({ data: { id: 42 } })
  renderBuy()
  fireEvent.click(screen.getByRole('button', { name: /order now/i }))
  const plus = screen.getByRole('button', { name: /increase quantity/i })
  fireEvent.click(plus)
  expect(plus).toBeDisabled() // stock is 2
  expect(screen.getByText('Only 2 in stock.')).toBeInTheDocument()
  expect(screen.getByText('KES 5,000')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText(/note for the shop/i), { target: { value: ' Pick up Saturday ' } })
  fireEvent.click(screen.getByRole('button', { name: /confirm order/i }))

  await waitFor(() => expect(screen.getByText(/Order #42 is in/)).toBeInTheDocument())
  expect(api.post).toHaveBeenCalledWith('/orders/', {
    items: [{ item_type: 'handbag', item_id: 7, quantity: 2 }],
    notes: 'Pick up Saturday',
  })
  expect(screen.getByRole('link', { name: /view my orders/i })).toHaveAttribute('href', '/orders')
})

it('shows the server reason when an order is refused', async () => {
  vi.mocked(api.post).mockImplementation(async () => {
    throw Object.assign(new Error('400'), { response: { data: { detail: 'Handbag 7 not found.' } } })
  })
  renderBuy()
  await userEvent.click(screen.getByRole('button', { name: /order now/i }))
  await userEvent.click(screen.getByRole('button', { name: /confirm order/i }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Handbag 7 not found.')
})

it('after ordering, offers to send the saved order to the shop on WhatsApp', async () => {
  vi.mocked(api.post).mockResolvedValue({ data: {
    id: 42, customer_username: 'amina', status: 'PENDING', status_display: 'Pending',
    total_amount: '5000.00', notes: 'Pick up Saturday', admin_notes: '', created_at: '2026-12-31T10:00:00Z',
    items: [{ id: 1, item_type: 'handbag', item_name: 'Leather Tote', quantity: 2, unit_price: '2500.00', subtotal: '5000.00' }],
  } })
  renderBuy()
  fireEvent.click(screen.getByRole('button', { name: /order now/i }))
  fireEvent.click(screen.getByRole('button', { name: /confirm order/i }))

  const link = await screen.findByRole('link', { name: /send order on whatsapp/i })
  const url = new URL(link.getAttribute('href')!)
  expect(url.origin + url.pathname).toBe('https://wa.me/254708440390')
  const text = url.searchParams.get('text')!
  expect(text).toContain('order #42')
  expect(text).toContain('• Leather Tote × 2: KES 5,000')
  expect(text).toContain('Total: KES 5,000')
  expect(text).toContain('Note: Pick up Saturday')
  expect(text).toContain('Account: amina')
})
