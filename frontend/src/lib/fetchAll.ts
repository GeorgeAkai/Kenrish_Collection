import api from '@/lib/axios'
import type { PaginatedResponse } from '@/lib/types'

/**
 * Fetch every page of a paginated list endpoint, 100 rows at a time (the API's
 * max page size), so the page can show them with its own slider. Stops after
 * `maxPages` requests as a safety net.
 */
export async function fetchAll<T>(path: string, query: Record<string, string> = {}, maxPages = 10): Promise<T[]> {
  const out: T[] = []
  for (let page = 1; page <= maxPages; page++) {
    const q = new URLSearchParams({ ...query, page_size: '100', page: String(page) })
    const { data } = await api.get<PaginatedResponse<T>>(`${path}?${q}`)
    out.push(...(data.results ?? []))
    if (!data.next) break
  }
  return out
}
