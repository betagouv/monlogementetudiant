import { sql } from 'drizzle-orm'
import { EContactStatus } from '~/enums/contact-status'
import { contactRequests, type dossierFacileApplications } from '~/server/db/schema'

export type TAttribution = 'oui' | 'non' | 'non_renseigne'

/**
 * Le statut posé par le gestionnaire fait foi. La réponse de l'étudiant à l'enquête d'attribution ne
 * sert qu'aux demandes restées en « Contacté ».
 */
export const attributionOf = (row: {
  status: EContactStatus
  contactedAt: Date | null
  studentHousingObtained?: boolean | null
}): TAttribution | null => {
  if (row.status === EContactStatus.LOGEMENT_ATTRIBUE) return 'oui'
  if (row.status === EContactStatus.CONTACTE) {
    if (row.studentHousingObtained === true) return 'oui'
    if (row.studentHousingObtained === false) return 'non'
    return 'non_renseigne'
  }
  if (row.status === EContactStatus.NON_RETENU && row.contactedAt) return 'non'
  return null
}

export const attributionCounts = (table: typeof contactRequests | typeof dossierFacileApplications) => {
  const refused = sql`${table.status} = ${EContactStatus.NON_RETENU} and ${table.contactedAt} is not null`
  const contacted = sql`${table.status} = ${EContactStatus.CONTACTE}`

  if (table !== contactRequests) {
    return {
      oui: sql<number>`(count(*) filter (where ${table.status} = ${EContactStatus.LOGEMENT_ATTRIBUE}))::int`,
      non: sql<number>`(count(*) filter (where ${refused}))::int`,
      nonRenseigne: sql<number>`(count(*) filter (where ${contacted}))::int`,
    }
  }

  const answer = contactRequests.studentHousingObtained
  return {
    oui: sql<number>`(count(*) filter (where ${table.status} = ${EContactStatus.LOGEMENT_ATTRIBUE} or (${contacted} and ${answer} is true)))::int`,
    non: sql<number>`(count(*) filter (where (${refused}) or (${contacted} and ${answer} is false)))::int`,
    nonRenseigne: sql<number>`(count(*) filter (where ${contacted} and ${answer} is null))::int`,
  }
}
