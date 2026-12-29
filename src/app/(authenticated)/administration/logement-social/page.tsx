'use client'

import clsx from 'clsx'
import { MonthRangeFilter, useMonthRange } from '~/components/administration/metrics/month-range-filter'
import { useAdminSocialHousingClicks, useAdminSocialHousingScope } from '~/hooks/use-admin-metrics'
import type { TSocialHousingClicks } from '~/server/admin-metrics/social-housing'
import styles from '../administration.module.css'

const fmt = (value: number) => value.toLocaleString('fr-FR')

const percent = (value: number | null) =>
  value === null ? '–' : `${(value * 100).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`

const monthHeader = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' })

const longMonth = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })

const departmentLabel = (code: string | null, name: string | null) => (code === null ? 'Département inconnu' : `${code} – ${name}`)

const ClicksTable = ({ clicks }: { clicks: TSocialHousingClicks }) => (
  <div className="fr-table fr-table--no-caption fr-mb-0">
    <div className="fr-table__wrapper">
      <div className="fr-table__container">
        <div className="fr-table__content">
          <table>
            <caption>Redirections vers la demande de logement social, par mois et par département</caption>
            <thead>
              <tr>
                <th scope="col">Département</th>
                {clicks.months.map((month) => (
                  <th key={month} scope="col" className="fr-cell--right">
                    {monthHeader(month)}
                  </th>
                ))}
                <th scope="col" className="fr-cell--right">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Total</th>
                {clicks.months.map((month, index) => (
                  <td key={month} className="fr-cell--right fr-text--bold">
                    {fmt(clicks.totals[index] ?? 0)}
                  </td>
                ))}
                <td className="fr-cell--right fr-text--bold">{fmt(clicks.total)}</td>
              </tr>
              {clicks.rows.map((row) => (
                <tr key={row.departmentCode ?? 'inconnu'}>
                  <th scope="row" className="fr-text--regular">
                    {departmentLabel(row.departmentCode, row.departmentName)}
                  </th>
                  {clicks.months.map((month, index) => (
                    <td key={month} className="fr-cell--right">
                      {fmt(row.values[index] ?? 0)}
                    </td>
                  ))}
                  <td className="fr-cell--right">{fmt(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
)

export default function SocialHousingPage() {
  const [range, setRange] = useMonthRange()
  const scope = useAdminSocialHousingScope()
  const clicks = useAdminSocialHousingClicks(range)

  const cards = [
    {
      label: 'Gestionnaires concernés',
      value: scope.data && fmt(scope.data.owners),
      icon: 'fr-icon-building-line',
      color: styles.statCardBlue,
    },
    {
      label: 'Résidences concernées',
      value: scope.data && fmt(scope.data.residences),
      icon: 'fr-icon-home-4-line',
      color: styles.statCardGreen,
    },
    { label: 'Logements concernés', value: scope.data && fmt(scope.data.apartments), icon: 'ri-door-line', color: styles.statCardOrange },
    {
      label: 'Part du total de logements',
      value: scope.data && percent(scope.data.share),
      icon: 'fr-icon-pie-chart-2-line',
      color: styles.statCardPurple,
    },
  ]

  return (
    <>
      <div className="fr-mb-3w">
        <h1 className="fr-h3 fr-mb-0">Demandes de logement social</h1>
        <p className="fr-text--sm fr-text-mention--grey fr-mt-1v fr-mb-0">
          Clics sur le lien « Faire une demande de logement social » des fiches résidence. Le périmètre couvre les résidences publiées qui
          exigent une demande de logement social.
        </p>
      </div>

      {scope.isError && <p className="fr-error-text">Périmètre indisponible</p>}
      <div className={clsx(styles.statsGrid, 'fr-mb-3w')}>
        {cards.map((card) => (
          <div key={card.label} className={clsx(styles.statCard, card.color)}>
            <div className={styles.statLabel}>{card.label}</div>
            <div className={clsx(styles.statValue, 'fr-mt-1v')}>{card.value ?? '-'}</div>
            <span className={clsx(card.icon, styles.statIcon)} aria-hidden="true" />
          </div>
        ))}
      </div>

      <section className={clsx(styles.card, 'fr-mb-3w')} aria-labelledby="redirections-logement-social">
        <div className={styles.cardHeader}>
          <h2 id="redirections-logement-social" className={clsx(styles.cardTitle, 'fr-mb-0')}>
            Redirections vers la demande de logement social
          </h2>
        </div>
        <div className="fr-p-2w">
          <MonthRangeFilter range={range} onChange={setRange} />
          {clicks.isLoading && <p>Chargement...</p>}
          {clicks.isError && <p className="fr-error-text">Période invalide ou données indisponibles</p>}
          {clicks.data &&
            (clicks.data.trackedSince === null ? (
              <p className="fr-text--sm fr-mb-0">Aucun clic enregistré pour le moment</p>
            ) : (
              <>
                <p className="fr-text--sm fr-text-mention--grey">
                  Relevé mis à jour chaque nuit, depuis {longMonth(clicks.data.trackedSince)}. Le département est celui de la résidence.
                </p>
                <ClicksTable clicks={clicks.data} />
              </>
            ))}
        </div>
      </section>
    </>
  )
}
