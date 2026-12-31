import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi } from 'vitest'
import api from '@/lib/axios'
import { AuthProvider } from '@/contexts/AuthContext'
import { LanguageProvider } from '@/contexts/LanguageContext'
import { ToastProvider } from '@/contexts/ToastContext'
import CatalogueDetail from './CatalogueDetail'

vi.mock('@/lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }))

const bag = {
  id: 7, name: 'Leather Tote', description: 'Soft leather.', price: '2500.00', max_price: null,
  stock_quantity: 3, image: null, average_rating: 4, is_published: true, created_at: '2026-01-01T00:00:00Z',
}

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/handbags/7']}>
      <LanguageProvider>
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route path="/handbags/:id" element={<CatalogueDetail kind="handbags" />} />
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </LanguageProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => { vi.mocked(api.get).mockReset() })

it('shows the item once it loads', async () => {
  vi.mocked(api.get).mockResolvedValue({ data: bag })
  renderDetail()
  expect(await screen.findByRole('heading', { name: 'Leather Tote' })).toBeInTheDocument()
  expect(api.get).toHaveBeenCalledWith('/handbags/7/')
})

it('says the item is gone on a 404, without offering a retry', async () => {
  vi.mocked(api.get).mockRejectedValue({ response: { status: 404 } })
  renderDetail()
  expect(await screen.findByText("We couldn't find this item")).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument()
})

it('offers a retry after a network failure, and the retry loads the item', async () => {
  vi.mocked(api.get).mockRejectedValueOnce(new Error('Network Error')).mockResolvedValue({ data: bag })
  renderDetail()
  await userEvent.click(await screen.findByRole('button', { name: /try again/i }))
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Leather Tote' })).toBeInTheDocument())
})
