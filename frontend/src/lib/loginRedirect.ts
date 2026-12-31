import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Router state carried to /login (and on to /signup) so the customer comes back afterwards. */
export interface ReturnState { from: string }

/** The current page, as `state` for a link or redirect to /login. */
export function useReturnState(): ReturnState {
  const { pathname, search } = useLocation()
  return { from: pathname + search }
}

/** Send a signed-out customer to sign in, then back to this page. */
export function useGoToLogin() {
  const navigate = useNavigate()
  const state = useReturnState()
  return useCallback(() => navigate('/login', { state }), [navigate, state])
}

/**
 * The page to return to after signing in, or null. Only same-site paths are
 * accepted ("/x", never "//evil.com" or "https://..."), so router state can
 * never become an open redirect.
 */
export function returnPath(state: unknown): string | null {
  const from = (state as Partial<ReturnState> | null)?.from
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//')) return null
  if (/^\/(login|signup|forgot-password|reset-password)\b/.test(from)) return null
  return from
}
