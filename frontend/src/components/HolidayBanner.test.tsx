import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/lib/axios'
import { LanguageProvider } from '@/contexts/LanguageContext'
import HomeHolidayBanner from './HolidayBanner'

vi.mock('@/lib/axios', () => ({ default: { get: vi.fn() } }))

const banner = {
  id: 7, template: 'new-year', theme: 'newyear', title: 'Happy New Year', message: 'Heri ya Mwaka Mpya!',
  link_url: '/offers', link_label: 'See offers', image: null, start_date: '2026-12-29', end_date: '2027-01-04',
  is_active: true, created_at: '2026-12-01T00:00:00Z',
}

const renderIt = () => render(<LanguageProvider><MemoryRouter><HomeHolidayBanner /></MemoryRouter></LanguageProvider>)

beforeEach(() => {
  sessionStorage.clear()
  vi.mocked(api.get).mockReset()
})

describe('HomeHolidayBanner', () => {
  it("shows today's banner with its message and button", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { banner } })
    renderIt()
    expect(await screen.findByText('Happy New Year')).toBeInTheDocument()
    expect(screen.getByText('Heri ya Mwaka Mpya!')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See offers' })).toHaveAttribute('href', '/offers')
    expect(api.get).toHaveBeenCalledWith('/holiday-banner/')
  })

  it('shows nothing when no banner is running', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { banner: null } })
    renderIt()
    await waitFor(() => expect(api.get).toHaveBeenCalled())
    expect(screen.queryByTestId('holiday-banner')).not.toBeInTheDocument()
  })

  it('stays hidden for the rest of the visit once dismissed', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { banner } })
    const first = renderIt()
    await userEvent.click(await screen.findByRole('button', { name: /hide this message/i }))
    expect(screen.queryByText('Happy New Year')).not.toBeInTheDocument()
    first.unmount()

    renderIt()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('Happy New Year')).not.toBeInTheDocument()
  })
})
