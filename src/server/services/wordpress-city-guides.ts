import { z } from 'zod'

const WP_PAGES_API_URL = 'https://info.monlogementetudiant.beta.gouv.fr/wp-json/wp/v2/pages'
/** Page WordPress « Préparer sa vie étudiante » : les guides ville sont ses pages enfants. */
const CITY_GUIDES_PARENT_PAGE_ID = 28
/** Plafond de l'API WordPress, largement au-dessus du nombre de guides ville. */
const MAX_PER_PAGE = 100

const ZWordpressCityGuides = z.array(
  z.object({
    slug: z.string(),
    link: z.url(),
  }),
)

/**
 * Guides ville du WordPress `info.`, indexés par slug. Les slugs WordPress suivent la même forme que ceux
 * de la table `city` (slugify du nom de commune). Map vide si WordPress ne répond pas : le lien est
 * simplement masqué.
 */
async function getWordpressCityGuides(): Promise<Map<string, string>> {
  try {
    const params = new URLSearchParams({
      parent: String(CITY_GUIDES_PARENT_PAGE_ID),
      per_page: String(MAX_PER_PAGE),
      status: 'publish',
      _fields: 'slug,link',
    })
    const res = await fetch(`${WP_PAGES_API_URL}?${params.toString()}`, {
      next: { revalidate: 3600 },
      // Cache froid : la fiche résidence attend WordPress, autant ne pas l'attendre plus de quelques secondes.
      signal: AbortSignal.timeout(5_000),
    })
    if (!res.ok) return new Map()

    const parsed = ZWordpressCityGuides.safeParse(await res.json())
    if (!parsed.success) return new Map()

    return new Map(parsed.data.map((page) => [page.slug, page.link]))
  } catch {
    return new Map()
  }
}

/** URL du guide ville WordPress de la commune, ou `null` si la ville n'a pas de guide. */
export async function getWordpressCityGuideUrl(citySlug: string | null | undefined): Promise<string | null> {
  if (!citySlug) return null
  const guides = await getWordpressCityGuides()
  return guides.get(citySlug) ?? null
}
