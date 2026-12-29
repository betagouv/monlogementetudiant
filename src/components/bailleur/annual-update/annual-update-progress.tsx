import { getTranslations } from 'next-intl/server'
import styles from './annual-update-progress.module.css'

export async function AnnualUpdateProgress({ upToDate, total }: { upToDate: number; total: number }) {
  const t = await getTranslations('bailleur.annualUpdate')
  const label = t('progress', { upToDate, total })

  return (
    <div>
      <p className="fr-text--sm fr-mb-1w">{label}</p>
      <progress className={styles.progress} value={upToDate} max={Math.max(total, 1)} aria-label={label} />
    </div>
  )
}
