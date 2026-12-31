import { useEffect } from 'react'

/**
 * Per-page <title>, description, canonical link and share tags.
 *
 * Django writes these into index.html on the first request (kenrish/seo.py),
 * which is what WhatsApp/Facebook previews and the first Google crawl see.
 * This module keeps them right while the customer moves around inside the
 * app. Keep STATIC_PAGES in step with the table of the same name in seo.py.
 */
export interface PageMeta {
  title?: string | null
  description?: string | null
  image?: string | null
  noindex?: boolean
}

export const SITE_NAME = 'Kenrish Collection'
const DEFAULT_TITLE = 'Kenrish Collection | Beauty Salon & Fashion Boutique, Nakuru'
const DEFAULT_DESCRIPTION = "Kenrish Collection, Nakuru's premier beauty salon and fashion boutique. Shop handbags, clothing, and beauty products, or book salon services online."

export const STATIC_PAGES: Record<string, [title: string | null, description: string]> = {
  '/': [null, DEFAULT_DESCRIPTION],
  '/beauty': ['Beauty Salon in Nakuru', 'Hairdressing, barbering, nails and beauty products at Kenrish Collection, Shabaab, Nakuru.'],
  '/beauty/services': ['Salon Services & Booking', 'See salon services and prices, then book an appointment online at Kenrish Collection, Nakuru.'],
  '/beauty/products': ['Beauty Products', 'Cosmetics, skincare and beauty essentials at Kenrish Collection, Nakuru.'],
  '/beauty/gallery': ['Salon Gallery', 'Hairstyles, nails and looks from the Kenrish Collection salon in Nakuru.'],
  '/beauty/reservations': ['Book an Appointment', 'Pick a day and time for your salon visit at Kenrish Collection, Nakuru.'],
  '/fashion': ['Fashion Boutique', 'Clothes and handbags from the Kenrish Collection boutique in Nakuru.'],
  '/clothes': ['Clothing', "Women's clothing from the Kenrish Collection boutique in Nakuru."],
  '/handbags': ['Handbags', 'Handbags from the Kenrish Collection boutique in Nakuru.'],
  '/products': ['Beauty Products', 'Cosmetics, skincare and beauty essentials at Kenrish Collection, Nakuru.'],
  '/services': ['Salon Services', 'Salon services and prices at Kenrish Collection, Nakuru.'],
  '/gallery': ['Gallery', 'Photos from Kenrish Collection, Nakuru.'],
  '/offers': ['Current Offers', 'Current deals on beauty products, clothes and handbags at Kenrish Collection.'],
  '/about': ['About Us', 'Kenrish Collection is a beauty salon and fashion boutique in Shabaab, Nakuru, Kenya.'],
  '/reservation': ['Book an Appointment', 'Pick a day and time for your salon visit at Kenrish Collection, Nakuru.'],
  '/privacy-policy': ['Privacy Policy', 'How Kenrish Collection handles your personal information.'],
  '/terms-of-service': ['Terms of Service', 'Terms for shopping and booking with Kenrish Collection.'],
}

const PRIVATE_PAGES: Record<string, string> = {
  '/login': 'Sign in', '/signup': 'Create an account', '/forgot-password': 'Reset your password',
  '/reset-password': 'Choose a new password', '/profile': 'My profile', '/wishlist': 'My wishlist',
  '/orders': 'My orders', '/change-password': 'Change password', '/admin': 'Admin',
}

const DETAIL_SECTIONS: Record<string, string> = { products: 'Beauty Products', handbags: 'Handbags', clothes: 'Clothing' }

// The share image Django put in the page; restored on pages without their own photo.
let defaultImage: string | null = null

function setMeta(selector: string, attr: 'name' | 'property', key: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.content = value
}

/** Write `meta` for the current URL into <head>. */
export function applyPageMeta(meta: PageMeta) {
  const title = meta.title ? `${meta.title} | ${SITE_NAME}` : DEFAULT_TITLE
  const description = meta.description || DEFAULT_DESCRIPTION

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!canonical) {
    canonical = document.createElement('link')
    canonical.rel = 'canonical'
    canonical.href = window.location.origin + '/'
    document.head.appendChild(canonical)
  }
  // Same origin Django used (settings.SITE_URL), whatever host served the page.
  const origin = new URL(canonical.href, window.location.href).origin
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  const url = origin + path
  canonical.href = url

  if (defaultImage === null) {
    defaultImage = document.head.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content ?? ''
  }
  const image = meta.image || defaultImage

  document.title = title
  setMeta('meta[name="description"]', 'name', 'description', description)
  setMeta('meta[property="og:url"]', 'property', 'og:url', url)
  setMeta('meta[property="og:title"]', 'property', 'og:title', title)
  setMeta('meta[property="og:description"]', 'property', 'og:description', description)
  setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title)
  setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description)
  if (image) {
    setMeta('meta[property="og:image"]', 'property', 'og:image', image)
    setMeta('meta[name="twitter:image"]', 'name', 'twitter:image', image)
  }

  const robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')
  if (meta.noindex && !robots) setMeta('meta[name="robots"]', 'name', 'robots', 'noindex')
  if (!meta.noindex && robots) robots.remove()
}

/** Meta for a route from the tables above (detail pages refine it once loaded). */
export function routeMeta(pathname: string): PageMeta {
  const path = pathname.replace(/\/+$/, '') || '/'
  const page = STATIC_PAGES[path]
  if (page) return { title: page[0], description: page[1] }
  const privateKey = Object.keys(PRIVATE_PAGES).find(p => path === p || path.startsWith(p + '/'))
  if (privateKey) return { title: PRIVATE_PAGES[privateKey], noindex: true }
  const detail = path.match(/^\/(products|handbags|clothes)\/\d+$/)
  if (detail) return { title: DETAIL_SECTIONS[detail[1]] }
  return { title: 'Page not found', noindex: true }
}

/** Set this page's meta; pass null while its data is still loading. */
export function usePageMeta(meta: PageMeta | null) {
  const { title, description, image, noindex } = meta ?? {}
  const ready = meta !== null
  useEffect(() => {
    if (ready) applyPageMeta({ title, description, image, noindex })
  }, [ready, title, description, image, noindex])
}

/** One-line description for a catalogue item: price, then its description. */
export function itemDescription(price: string, description?: string | null) {
  const text = `${price}. ${(description ?? '').replace(/\s+/g, ' ').trim()}`.replace(/\.\s*$/, '.')
  return text.length <= 160 ? text : text.slice(0, 159).replace(/\s+\S*$/, '') + '…'
}
