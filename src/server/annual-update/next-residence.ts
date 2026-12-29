export type TunnelResidence = { slug: string; upToDate: boolean }

export type NextResidence = { kind: 'residence'; slug: string } | { kind: 'list' }

export function pickNextResidence(residences: TunnelResidence[], afterSlug?: string, skip = false): NextResidence {
  const currentIndex = afterSlug ? residences.findIndex((r) => r.slug === afterSlug) : -1
  const current = residences[currentIndex]
  if (current && !skip && !current.upToDate) return { kind: 'residence', slug: current.slug }

  const ordered = [...residences.slice(currentIndex + 1), ...residences.slice(0, Math.max(currentIndex, 0))]
  const next = ordered.find((r) => !r.upToDate)
  return next ? { kind: 'residence', slug: next.slug } : { kind: 'list' }
}
