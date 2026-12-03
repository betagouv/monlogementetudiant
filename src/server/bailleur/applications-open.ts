type ApplicationsState = { acceptsApplications: boolean; applicationsSuspendedAt: Date | null }

export const isOpenToApplications = (row: ApplicationsState) => row.acceptsApplications && row.applicationsSuspendedAt === null

type ContactRequestAvailability = { nbAvailableApartments: number | null; acceptWaitingList: boolean | null }

/**
 * Bouton « Être recontacté » : ouvert quand la résidence a des disponibilités, ou quand elle est
 * complète mais accepte la liste d'attente. Une disponibilité inconnue compte comme « complète ».
 */
export const acceptsContactRequests = ({ nbAvailableApartments, acceptWaitingList }: ContactRequestAvailability) =>
  (nbAvailableApartments ?? 0) > 0 || acceptWaitingList === true

export type TReceptionState = 'open' | 'suspended' | 'excluded' | 'unpublished'

type ReceptionRow = { published: boolean; acceptsApplications: boolean; applicationsSuspendedAt: Date | null }

export const receptionState = (row: ReceptionRow): TReceptionState => {
  if (!row.published) return 'unpublished'
  if (!row.acceptsApplications) return 'excluded'
  if (row.applicationsSuspendedAt !== null) return 'suspended'
  return 'open'
}
