import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@/contexts/LanguageContext'
import PagedSlider from './PagedSlider'
import { pageList } from '@/lib/pageList'

const items = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `Item ${i + 1}` }))

function Search() {
  return <p data-testid="search">{useLocation().search}</p>
}

function renderSlider(props: { entry?: string; resetKey?: unknown; count?: number } = {}) {
  const list = items.slice(0, props.count ?? items.length)
  const ui = (resetKey: unknown) => (
    <MemoryRouter initialEntries={[props.entry ?? '/']}>
      <LanguageProvider>
        <PagedSlider
          items={list}
          getKey={i => i.id}
          renderItem={i => <div>{i.name}</div>}
          pageSize={4}
          slideClassName="grid"
          resetKey={resetKey}
          label="Things"
        />
        <Search />
      </LanguageProvider>
    </MemoryRouter>
  )
  const r = render(ui(props.resetKey))
  return { ...r, rerenderWith: (key: unknown) => r.rerender(ui(key)) }
}

describe('pageList', () => {
  it('lists every page when there are few', () => {
    expect(pageList(5, 2)).toEqual([0, 1, 2, 3, 4])
  })
  it('collapses long runs into gaps around the current page', () => {
    expect(pageList(12, 5)).toEqual([0, 'gap', 4, 5, 6, 'gap', 11])
    expect(pageList(12, 0)).toEqual([0, 1, 'gap', 11])
  })
})

describe('PagedSlider', () => {
  it('splits items into slides of one page each', () => {
    renderSlider()
    const slides = screen.getAllByRole('group')
    expect(slides).toHaveLength(3)
    expect(within(slides[0]).getAllByText(/Item/)).toHaveLength(4)
    expect(within(slides[2]).getAllByText(/Item/)).toHaveLength(2)
    expect(screen.getByText('Showing 1–4 of 10', { exact: false })).toBeInTheDocument()
  })

  it('moves between pages with the page buttons and keeps the page in the URL', () => {
    renderSlider()
    fireEvent.click(screen.getByRole('button', { name: 'Go to page 2' }))
    expect(screen.getByRole('button', { name: 'Go to page 2' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Showing 5–8 of 10', { exact: false })).toBeInTheDocument()
    expect(screen.getByTestId('search')).toHaveTextContent('?page=2')

    fireEvent.click(screen.getAllByRole('button', { name: 'Next page' })[0])
    expect(screen.getByText('Showing 9–10 of 10', { exact: false })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Next page' })[0]).toBeDisabled()
  })

  it('starts on the page named in the URL', () => {
    renderSlider({ entry: '/?page=3' })
    expect(screen.getByRole('button', { name: 'Go to page 3' })).toHaveAttribute('aria-current', 'page')
  })

  it('goes back to page 1 when the filter changes', () => {
    const { rerenderWith } = renderSlider({ resetKey: 'all' })
    fireEvent.click(screen.getByRole('button', { name: 'Go to page 3' }))
    rerenderWith('handbags')
    expect(screen.getByRole('button', { name: 'Go to page 1' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByTestId('search')).toHaveTextContent(/^$/)
  })

  it('shows a plain list with no controls when everything fits on one page', () => {
    renderSlider({ count: 3 })
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getAllByText(/Item/)).toHaveLength(3)
  })
})
