import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { applyPageMeta, routeMeta } from '@/lib/pageMeta'

/** Sets title/description/canonical for each route; detail pages refine it via usePageMeta. */
export default function RouteMeta() {
  const { pathname } = useLocation()
  useEffect(() => { applyPageMeta(routeMeta(pathname)) }, [pathname])
  return null
}
