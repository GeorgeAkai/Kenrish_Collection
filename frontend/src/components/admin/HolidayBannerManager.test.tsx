import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/lib/axios'
import { appQueryClient } from '@/lib/queryClient'
import type { HolidayBanner } from '@/lib/types'
import HolidayBannerManager from './HolidayBannerManager'

vi.mock('@/lib/axios', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))

let stored: HolidayBanner[] = []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T09:00:00+03:00'))
  appQueryClient.clear()
  stored = []
  vi.mocked(api.get).mockReset().mockImplementation(async (url: string) => {
    if (url === '/admin/holiday-banners/') return { data: stored }
    throw new Error(`unexpected GET ${url}`)
  })
  vi.mocked(api.post).mockReset().mockResolvedValue({ data: {} })
  vi.mocked(api.patch).mockReset().mockResolvedValue({ data: {} })
})
afterEach(() => { vi.useRealTimers() })

const renderIt = () => render(<MemoryRouter><HolidayBannerManager /></MemoryRouter>)

describe('HolidayBannerManager', () => {
  it('lists templates with the coming New Year first, set for the week around it', async () => {
    renderIt()
    const cards = await screen.findAllByRole('button', { name: /use this banner/i })
    expect(within(cards[0]).getByText("New Year's Day")).toBeInTheDocument()
    expect(within(cards[0]).getByText(/runs 29 Dec – 4 Jan/)).toBeInTheDocument()
    expect(screen.getByText('Jamhuri Day')).toBeInTheDocument()
    expect(screen.getByText("Valentine's Day")).toBeInTheDocument()
  })

  it('filters to Kenyan holidays', async () => {
    renderIt()
    await screen.findByText("Valentine's Day")
    await userEvent.click(screen.getByRole('button', { name: 'Kenya' }))
    expect(screen.queryByText("Valentine's Day")).not.toBeInTheDocument()
    expect(screen.getByText('Mashujaa Day')).toBeInTheDocument()
  })

  it('one click on a template opens it filled in; saving schedules it for that week', async () => {
    renderIt()
    await userEvent.click(await screen.findByText("New Year's Day"))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText(/headline/i)).toHaveValue('Happy New Year')
    expect(within(dialog).getByLabelText(/show from/i)).toHaveValue('29/12/2026')
    expect(within(dialog).getByLabelText(/until/i)).toHaveValue('04/01/2027')

    await userEvent.click(within(dialog).getByRole('button', { name: /save · shows 29 Dec – 4 Jan/i }))
    expect(api.post).toHaveBeenCalledTimes(1)
    const [url, body] = vi.mocked(api.post).mock.calls[0]
    expect(url).toBe('/admin/holiday-banners/')
    const fd = body as FormData
    expect(fd.get('template')).toBe('new-year')
    expect(fd.get('theme')).toBe('newyear')
    expect(fd.get('start_date')).toBe('2026-12-29')
    expect(fd.get('end_date')).toBe('2027-01-04')
    expect(fd.get('is_active')).toBe('true')
  })

  it('shows a scheduled banner with its status and marks the template as taken', async () => {
    stored = [{
      id: 3, template: 'new-year', theme: 'newyear', title: 'Happy New Year 2027', message: '', link_url: '', link_label: '',
      image: null, start_date: '2026-12-29', end_date: '2027-01-04', is_active: true, created_at: '2026-12-01T00:00:00Z',
    }]
    renderIt()
    expect(await screen.findByText('Showing now')).toBeInTheDocument()
    expect(screen.getByText('Happy New Year 2027')).toBeInTheDocument()
    expect(screen.getByText('✓ Already scheduled')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(api.patch).toHaveBeenCalledWith('/admin/holiday-banners/3/', { is_active: false })
  })

  it('shows the server\'s message when a field is rejected', async () => {
    vi.mocked(api.post).mockRejectedValue(Object.assign(new Error('400'), {
      isAxiosError: true, response: { status: 400, data: { link_url: ['Use a page on this site (like /offers) or a link starting with https://'] } },
    }))
    renderIt()
    await userEvent.click(await screen.findByText('Christmas'))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^save/i }))
    expect(await screen.findByText(/use a page on this site/i)).toBeInTheDocument()
  })
})
