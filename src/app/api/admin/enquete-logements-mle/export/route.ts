import { NextRequest } from 'next/server'
import {
  listPlacementSurveyRows,
  PLACEMENT_STATUS_FILTERS,
  type PlacementAdminRow,
  type PlacementStatusFilter,
} from '~/server/placement-survey/admin'
import { getServerSession } from '~/services/better-auth'
import { type TCsvColumn, toCsv } from '~/utils/csv'
import { formatDateTime } from '~/utils/formatDate'

type CsvRow = {
  ownerName: string
  accommodationName: string
  city: string | null
  capacity: number | null
  allocatedCount: number | null
  mleCount: number | null
  notTracked: string
  updatedAt: string
  updatedBy: string | null
  ownerGlobalAllocatedCount: number | null
  ownerGlobalMleCount: number | null
  ownerGlobalMleRate: number | null
  ownerSourceUnknown: string
  ownerComment: string | null
  ownerCompletedAt: string
}

const COLUMNS: TCsvColumn<CsvRow>[] = [
  { key: 'ownerName', header: 'Bailleur' },
  { key: 'accommodationName', header: 'Résidence' },
  { key: 'city', header: 'Ville' },
  { key: 'capacity', header: 'Nombre de logements' },
  { key: 'allocatedCount', header: 'Logements attribués' },
  { key: 'mleCount', header: 'Dont étudiants venus de MLE' },
  { key: 'notTracked', header: 'Non suivi' },
  { key: 'updatedAt', header: 'Dernière mise à jour' },
  { key: 'updatedBy', header: 'Auteur' },
  { key: 'ownerGlobalAllocatedCount', header: 'Bailleur : logements attribués (global)' },
  { key: 'ownerGlobalMleCount', header: 'Bailleur : dont MLE (global)' },
  { key: 'ownerGlobalMleRate', header: 'Bailleur : part MLE (%)' },
  { key: 'ownerSourceUnknown', header: 'Bailleur : provenance inconnue' },
  { key: 'ownerComment', header: 'Commentaire' },
  { key: 'ownerCompletedAt', header: 'Enquête bailleur complétée le' },
]

const yesNo = (value: boolean | null) => (value === null ? '' : value ? 'Oui' : 'Non')

const toCsvRow = (row: PlacementAdminRow): CsvRow => ({
  ownerName: row.ownerName,
  accommodationName: row.accommodationName,
  city: row.city,
  capacity: row.capacity,
  allocatedCount: row.allocatedCount,
  mleCount: row.mleCount,
  notTracked: yesNo(row.notTracked),
  updatedAt: row.updatedAt ? formatDateTime(row.updatedAt) : '',
  updatedBy: row.updatedBy,
  ownerGlobalAllocatedCount: row.ownerGlobalAllocatedCount,
  ownerGlobalMleCount: row.ownerGlobalMleCount,
  ownerGlobalMleRate: row.ownerGlobalMleRate,
  ownerSourceUnknown: yesNo(row.ownerSourceUnknown),
  ownerComment: row.ownerComment,
  ownerCompletedAt: row.ownerCompletedAt ? formatDateTime(row.ownerCompletedAt) : '',
})

export async function GET(request: NextRequest) {
  const session = await getServerSession()
  if (!session || session.user.role !== 'admin') {
    return new Response('Unauthorized', { status: 401 })
  }

  const statusParam = request.nextUrl.searchParams.get('status')
  const status: PlacementStatusFilter = PLACEMENT_STATUS_FILTERS.find((s) => s === statusParam) ?? 'all'
  const search = request.nextUrl.searchParams.get('search') ?? undefined

  const { rows } = await listPlacementSurveyRows({ status, search })
  const date = new Date().toISOString().slice(0, 10)

  return new Response(toCsv(COLUMNS, rows.map(toCsvRow)), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="enquete-logements-mle-${date}.csv"`,
    },
  })
}
