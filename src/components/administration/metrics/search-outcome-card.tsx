'use client'

import { useAdminSearchOutcomes } from '~/hooks/use-admin-metrics'
import type { TMonthRange } from '~/schemas/admin-metrics/month-range'
import { share } from '~/server/admin-metrics/months'

const formatCount = (value: number, total?: number) => {
  const part = total === undefined ? null : share(value, total)
  return `${value.toLocaleString('fr-FR')}${part === null ? '' : ` (${Math.round(part * 100)} %)`}`
}

const StatsTable = ({ caption, rows }: { caption: string; rows: [string, string][] }) => (
  <div className="fr-table fr-table--sm fr-mb-0">
    <div className="fr-table__wrapper">
      <div className="fr-table__container">
        <div className="fr-table__content">
          <table>
            <caption>{caption}</caption>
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
)

export const SearchOutcomeCard = ({ range }: { range: TMonthRange }) => {
  const { data, isLoading, isError } = useAdminSearchOutcomes(range)

  return (
    <>
      <h2 className="fr-h5 fr-mb-1v">Issue de la recherche</h2>
      <p className="fr-text--sm fr-text-mention--grey">
        Réponses des étudiants aux e-mails d&apos;alerte et à l&apos;enquête d&apos;obtention de logement, sur la période choisie
      </p>
      {isLoading && <p>Chargement...</p>}
      {isError && <p className="fr-error-text">Période invalide ou données indisponibles</p>}
      {data && (
        <>
          <p className="fr-text--lg fr-text--bold fr-mb-2w">
            {data.studentsHousedViaMle.toLocaleString('fr-FR')} étudiant(s) logé(s) via Mon Logement Étudiant
            <span className="fr-text--sm fr-text--regular fr-text-mention--grey">
              {' '}
              — compté(s) une seule fois, toutes sources confondues
            </span>
          </p>
          <div className="fr-grid-row fr-grid-row--gutters">
            <div className="fr-col-12 fr-col-md-6">
              <StatsTable
                caption="E-mails d'expiration et de désactivation d'alerte"
                rows={[
                  ['Étudiants ayant répondu', formatCount(data.alertEmails.answered)],
                  ["J'ai trouvé via MLE", formatCount(data.alertEmails.foundViaMle, data.alertEmails.answered)],
                  ["J'ai trouvé ailleurs", formatCount(data.alertEmails.foundElsewhere, data.alertEmails.answered)],
                  ['Je cherche encore', formatCount(data.alertEmails.stillSearching, data.alertEmails.answered)],
                  ['Je ne cherche plus', formatCount(data.alertEmails.noLongerSearching, data.alertEmails.answered)],
                  ["Réponses depuis l'e-mail d'expiration", formatCount(data.alertEmails.fromExpiryReminder)],
                  ["Réponses depuis l'e-mail de désactivation", formatCount(data.alertEmails.fromDeactivation)],
                ]}
              />
            </div>
            <div className="fr-col-12 fr-col-md-6">
              <StatsTable
                caption="Enquête d'obtention de logement (demandes de contact)"
                rows={[
                  ['Enquêtes envoyées', formatCount(data.contactSurvey.sent)],
                  ['Réponses reçues', formatCount(data.contactSurvey.answered)],
                  ['Logement obtenu', formatCount(data.contactSurvey.yes, data.contactSurvey.answered)],
                  ['Logement non obtenu', formatCount(data.contactSurvey.no, data.contactSurvey.answered)],
                ]}
              />
            </div>
          </div>
        </>
      )}
    </>
  )
}
