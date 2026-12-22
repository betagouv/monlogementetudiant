'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import Table from '@codegouvfr/react-dsfr/Table'
import clsx from 'clsx'
import { useAdminAnnualUpdateStats, useAdminKeyInfoSnapshots, useTakeKeyInfoSnapshot } from '~/hooks/use-admin-annual-update'
import { formatDateTime } from '~/utils/formatDate'
import styles from '../administration.module.css'

const ratio = (part: number, total: number) => (total === 0 ? '-' : `${Math.round((part / total) * 100)} %`)
const share = (part: number, total: number) => `${part} / ${total} (${ratio(part, total)})`

export function AnnualUpdateDashboard() {
  const { data: stats } = useAdminAnnualUpdateStats()
  const { data: snapshots } = useAdminKeyInfoSnapshots()
  const takeSnapshot = useTakeKeyInfoSnapshot()

  return (
    <>
      <div className="fr-mb-3w fr-flex fr-justify-content-space-between fr-align-items-center fr-flex-wrap fr-flex-gap-2v">
        <div className="fr-flex fr-align-items-center fr-flex-gap-2v">
          <div className={styles.pageIcon}>
            <span className={clsx(styles.pageIconBadge, 'fr-icon-calendar-line')} aria-hidden="true" />
          </div>
          <h1 className="fr-h3 fr-mb-0">Mise à jour annuelle 2027</h1>
        </div>
        <Button iconId="fr-icon-camera-line" priority="secondary" disabled={takeSnapshot.isPending} onClick={() => takeSnapshot.mutate()}>
          Enregistrer une mesure
        </Button>
      </div>

      {takeSnapshot.isError && <Alert className="fr-mb-3w" severity="error" small description="Le relevé a échoué, veuillez réessayer." />}

      <p className="fr-text--sm fr-text-mention--grey">
        Résidences publiées hors CROUS. Les logements sont comptés à partir du nombre total de logements de chaque résidence.
      </p>

      <div className={clsx(styles.statsGrid, 'fr-mb-5w')}>
        <div className={clsx(styles.statCard, styles.statCardBlue)}>
          <div className={styles.statLabel}>Résidences aux loyers mis à jour</div>
          <div className={styles.statValue}>{stats ? share(stats.rentsConfirmedResidences, stats.residencesTotal) : '-'}</div>
        </div>
        <div className={clsx(styles.statCard, styles.statCardBlue)}>
          <div className={styles.statLabel}>Logements aux loyers mis à jour</div>
          <div className={styles.statValue}>{stats ? share(stats.rentsConfirmedApartments, stats.apartmentsTotal) : '-'}</div>
        </div>
        <div className={clsx(styles.statCard, styles.statCardGreen)}>
          <div className={styles.statLabel}>Résidences aux infos clés complètes</div>
          <div className={styles.statValue}>{stats ? share(stats.residencesComplete, stats.residencesTotal) : '-'}</div>
        </div>
        <div className={clsx(styles.statCard, styles.statCardGreen)}>
          <div className={styles.statLabel}>Logements aux infos clés complètes</div>
          <div className={styles.statValue}>{stats ? share(stats.apartmentsComplete, stats.apartmentsTotal) : '-'}</div>
        </div>
      </div>

      <h2 className="fr-h5">Relevés</h2>
      <p className="fr-text--sm">
        Un relevé est figé automatiquement à l’activation de la campagne. Enregistrez-en un en mars pour mesurer l’évolution.
      </p>
      {snapshots && snapshots.length === 0 ? (
        <p>Aucun relevé pour le moment.</p>
      ) : (
        <Table
          fixed
          headers={['Date', 'Origine', 'Loyers (résidences)', 'Loyers (logements)', 'Infos clés (résidences)', 'Infos clés (logements)']}
          data={(snapshots ?? []).map((s) => [
            formatDateTime(s.takenAt),
            s.trigger === 'activation' ? 'Activation' : 'Manuel',
            share(s.rentsConfirmedResidences, s.residencesTotal),
            share(s.rentsConfirmedApartments, s.apartmentsTotal),
            share(s.residencesComplete, s.residencesTotal),
            share(s.apartmentsComplete, s.apartmentsTotal),
          ])}
        />
      )}
    </>
  )
}
