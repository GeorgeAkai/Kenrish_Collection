import { lazy, type ComponentType } from 'react'

const RELOAD_KEY = 'kenrish-chunk-reload-at'

/**
 * React.lazy for a route page, safe across deploys.
 *
 * Each deploy renames the JS chunks. A tab opened before the deploy still
 * asks for the old names, which no longer exist, and the import fails. When
 * that happens we reload once to pick up the new build; the timestamp guard
 * stops a reload loop if the chunk is missing for some other reason (for
 * example the phone is offline), in which case the error reaches the page.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await factory()
    } catch (err) {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
      if (navigator.onLine && Date.now() - last > 10_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
        window.location.reload()
        return new Promise<never>(() => {})
      }
      throw err
    }
  })
}
