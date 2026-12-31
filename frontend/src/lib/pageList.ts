/** Page numbers to show, with 'gap' where a run is skipped: 1 … 4 5 6 … 12. */
export function pageList(count: number, current: number): (number | 'gap')[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i)
  const keep = [...new Set([0, count - 1, current - 1, current, current + 1])]
    .filter(p => p >= 0 && p < count)
    .sort((a, b) => a - b)
  const out: (number | 'gap')[] = []
  keep.forEach((p, i) => {
    if (i > 0 && p - keep[i - 1] > 1) out.push('gap')
    out.push(p)
  })
  return out
}
