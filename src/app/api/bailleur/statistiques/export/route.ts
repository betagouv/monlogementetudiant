import { NextRequest } from 'next/server'
import { getOwnerForUser } from '~/server/bailleur/get-owner-for-user'
import { countTerritorySearches, getDateRange, listAccommodationStats, ZStatisticsPeriod } from '~/server/statistics/accommodation-stats'
import { getServerSession } from '~/services/better-auth'
import { type TCsvColumn, toCsv } from '~/utils/csv'
import { formatIsoDate } from '~/utils/date-helpers'

type TStatsCsvRow = {
  residence: string
  ville: string | null
  codePostal: string | null
  publiee: boolean
  vues: number
  consultationsOffre: number
  favoris: number
  recherchesVille: number
  recherchesDepartement: number
  periodeDebut: string
  periodeFin: string
}

const COLUMNS: TCsvColumn<TStatsCsvRow>[] = [
  { key: 'residence', header: 'Résidence' },
  { key: 'ville', header: 'Ville' },
  { key: 'codePostal', header: 'Code postal' },
  { key: 'publiee', header: 'Publiée' },
  { key: 'vues', header: 'Vues de la fiche' },
  { key: 'consultationsOffre', header: "Consultations de l'offre" },
  { key: 'favoris', header: 'Mises en favori' },
  // Comptées par territoire : identiques pour toutes les résidences d'une même ville, à ne pas additionner.
  { key: 'recherchesVille', header: 'Recherches dans la ville' },
  { key: 'recherchesDepartement', header: 'Recherches dans le département' },
  // Répétées sur chaque ligne : un fichier détaché de son nom reste interprétable.
  { key: 'periodeDebut', header: 'Début de période' },
  { key: 'periodeFin', header: 'Fin de période' },
]

export async function GET(request: NextRequest) {
  const session = await getServerSession()
  if (!session) return new Response('Unauthorized', { status: 401 })
  if (session.user.role !== 'owner' && session.user.role !== 'admin') {
    return new Response('Forbidden', { status: 403 })
  }

  const period = ZStatisticsPeriod.safeParse(request.nextUrl.searchParams.get('period') ?? '30d')
  if (!period.success) return new Response('Période invalide', { status: 400 })

  const ownerIdParam = request.nextUrl.searchParams.get('ownerId')
  const ownerId = ownerIdParam ? Number(ownerIdParam) : undefined
  if (ownerIdParam && !Number.isInteger(ownerId)) return new Response('Gestionnaire invalide', { status: 400 })

  const owner = await getOwnerForUser(session.user.id, ownerId)
  if (!owner) return new Response('Forbidden', { status: 403 })

  const { from, to } = getDateRange(period.data)
  const [stats, searches] = await Promise.all([
    listAccommodationStats({ ownerId: owner.id, period: period.data }),
    countTerritorySearches({ ownerId: owner.id, period: period.data }),
  ])

  const csv = toCsv(
    COLUMNS,
    stats.map((row) => ({
      residence: row.name,
      ville: row.cityName,
      codePostal: row.postalCode,
      publiee: row.published,
      vues: row.nbViews,
      consultationsOffre: row.nbConsultOffer,
      favoris: row.nbFavorites,
      recherchesVille: row.cityId === null ? 0 : (searches.byCity.get(row.cityId) ?? 0),
      recherchesDepartement: row.departmentId === null ? 0 : (searches.byDepartment.get(row.departmentId) ?? 0),
      periodeDebut: formatIsoDate(from),
      periodeFin: formatIsoDate(to),
    })),
  )

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="statistiques-${owner.slug}-${period.data}-${formatIsoDate(to)}.csv"`,
    },
  })
}
