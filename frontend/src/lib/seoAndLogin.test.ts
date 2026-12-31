import { applyPageMeta, routeMeta, itemDescription } from './pageMeta'
import { returnPath } from './loginRedirect'

describe('returnPath (where to go after signing in)', () => {
  it('accepts same-site paths', () => {
    expect(returnPath({ from: '/handbags/7' })).toBe('/handbags/7')
    expect(returnPath({ from: '/products?search=oil' })).toBe('/products?search=oil')
  })
  it('refuses anything that could leave the site or loop back to auth pages', () => {
    for (const from of ['//evil.com', 'https://evil.com', 'javascript:alert(1)', '/login', '/signup', '/reset-password?x=1', '']) {
      expect(returnPath({ from })).toBeNull()
    }
    expect(returnPath(null)).toBeNull()
    expect(returnPath({ from: 42 })).toBeNull()
  })
})

describe('routeMeta', () => {
  it('gives public pages their own title', () => {
    expect(routeMeta('/about')).toEqual({ title: 'About Us', description: expect.stringContaining('Nakuru') })
    expect(routeMeta('/about/')).toEqual(routeMeta('/about'))
  })
  it('marks account and admin pages noindex', () => {
    expect(routeMeta('/wishlist').noindex).toBe(true)
    expect(routeMeta('/admin/inventory/sales').noindex).toBe(true)
  })
  it('gives detail pages their section until the item loads', () => {
    expect(routeMeta('/handbags/3')).toEqual({ title: 'Handbags' })
  })
  it('marks unknown pages noindex', () => {
    expect(routeMeta('/nope').noindex).toBe(true)
  })
})

describe('applyPageMeta', () => {
  beforeEach(() => {
    document.head.innerHTML = `
      <title>x</title>
      <meta name="description" content="d" />
      <link rel="canonical" href="https://kenrishcollection.com/" />
      <meta property="og:url" content="https://kenrishcollection.com/" />
      <meta property="og:image" content="https://cdn.test/logo.jpeg" />`
    window.history.pushState({}, '', '/handbags/3/')
  })

  it('writes title, description, canonical (site origin, no trailing slash) and image', () => {
    applyPageMeta({ title: 'Tote | Handbags', description: 'KSh 2,500. Soft leather.', image: 'https://cdn.test/tote.jpg' })
    expect(document.title).toBe('Tote | Handbags | Kenrish Collection')
    expect(document.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe('https://kenrishcollection.com/handbags/3')
    expect(document.querySelector('meta[property="og:url"]')!.getAttribute('content')).toBe('https://kenrishcollection.com/handbags/3')
    expect(document.querySelector('meta[property="og:image"]')!.getAttribute('content')).toBe('https://cdn.test/tote.jpg')
    expect(document.querySelector('meta[name="twitter:title"]')!.getAttribute('content')).toBe('Tote | Handbags | Kenrish Collection')
  })

  it('adds and removes noindex', () => {
    applyPageMeta({ title: 'My wishlist', noindex: true })
    expect(document.querySelector('meta[name="robots"]')).not.toBeNull()
    applyPageMeta({ title: 'About Us' })
    expect(document.querySelector('meta[name="robots"]')).toBeNull()
  })
})

it('itemDescription leads with the price and stays under 160 characters', () => {
  expect(itemDescription('KES 1,500', 'Rich   cream.')).toBe('KES 1,500. Rich cream.')
  const long = itemDescription('KES 1', 'word '.repeat(100))
  expect(long.length).toBeLessThanOrEqual(160)
  expect(long.endsWith('…')).toBe(true)
})
