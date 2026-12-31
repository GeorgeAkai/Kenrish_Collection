/**
 * Registers dist/sw.js (built from pwa/sw.js) and reports when a new version
 * has downloaded and is waiting. The new worker only takes over when the
 * customer taps "Refresh" (applyUpdate), so a deploy never swaps code under a
 * page mid-visit.
 */
type Listener = (waiting: ServiceWorker | null) => void

let waitingWorker: ServiceWorker | null = null
const listeners = new Set<Listener>()

function setWaiting(worker: ServiceWorker | null) {
  waitingWorker = worker
  listeners.forEach(fn => fn(worker))
}

/** Subscribe to "update ready"; called at once with the current state. */
export function onUpdateReady(fn: Listener) {
  listeners.add(fn)
  fn(waitingWorker)
  return () => { listeners.delete(fn) }
}

/** Activate the waiting worker; the page reloads once it takes control. */
export function applyUpdate() {
  waitingWorker?.postMessage({ type: 'SKIP_WAITING' })
}

const HOUR = 60 * 60 * 1000

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  // On the very first install clients.claim() also fires controllerchange;
  // only reload when an older worker was already in charge.
  const hadController = !!sw.controller
  let reloading = false
  sw.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return
    reloading = true
    window.location.reload()
  })

  window.addEventListener('load', () => {
    sw.register('/sw.js').then(reg => {
      if (reg.waiting && sw.controller) setWaiting(reg.waiting)
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && sw.controller) setWaiting(worker)
        })
      })
      // Installed apps can stay open for days: look for a new deploy hourly
      // and whenever the app comes back to the foreground.
      setInterval(() => { reg.update().catch(() => {}) }, HOUR)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {})
      })
    }).catch(() => {})
  })
}
