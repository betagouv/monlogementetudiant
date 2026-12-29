'use client'

import { useAdminContactDeactivationReasons } from '~/hooks/use-admin-metrics'
import type { TMonthRange } from '~/schemas/admin-metrics/month-range'
import { share } from '~/server/admin-metrics/months'

const formatCount = (value: number, total?: number) => {
  const part = total === undefined ? null : share(value, total)
  return `${value.toLocaleString('fr-FR')}${part === null ? '' : ` (${Math.round(part * 100)} %)`}`
}

export const ContactDeactivationReasonsCard = ({ range }: { range: TMonthRange }) => {
  const { data, isLoading, isError } = useAdminContactDeactivationReasons(range)
  const rows: [string, string][] = data
    ? [
        ['Réponses reçues', formatCount(data.answered)],
        ['Gestionnaires ayant répondu', formatCount(data.owners)],
        ['Plus de disponibilités', formatCount(data.noAvailability, data.answered)],
        ['Trop de demandes', formatCount(data.tooManyRequests, data.answered)],
        ['Je passe par un autre canal', formatCount(data.otherChannel, data.answered)],
      ]
    : []

  return (
    <>
      <h2 className="fr-h5 fr-mb-1v">Motifs de désactivation du parcours contact</h2>
      <p className="fr-text--sm fr-text-mention--grey">
        Réponses en un clic des administrateurs depuis l&apos;e-mail de désactivation, sur la période choisie
      </p>
      {isLoading && <p>Chargement...</p>}
      {isError && <p className="fr-error-text">Période invalide ou données indisponibles</p>}
      {data && (
        <div className="fr-table fr-table--sm fr-mb-0">
          <div className="fr-table__wrapper">
            <div className="fr-table__container">
              <div className="fr-table__content">
                <table>
                  <caption className="fr-sr-only">Motifs de désactivation du parcours contact</caption>
                  <tbody>
                    {rows.map(([label, value]) => (
                      <tr key={label}>
                        <th scope="row">{label}</th>
                        <td>{value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
