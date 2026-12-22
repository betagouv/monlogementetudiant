import Alert from '@codegouvfr/react-dsfr/Alert'
import { getTranslations } from 'next-intl/server'
import type { TKeyInfoItem } from '~/server/annual-update/key-info'
import { ANNUAL_UPDATE_YEAR } from '~/server/annual-update/service'

export async function AnnualUpdateResidenceAlert({
  rentsConfirmed,
  missingKeyInfo,
}: {
  rentsConfirmed: boolean
  missingKeyInfo: TKeyInfoItem[]
}) {
  const t = await getTranslations('bailleur.annualUpdate')

  return (
    <div className="fr-px-2w fr-px-md-6w fr-pt-4w">
      <Alert
        severity="warning"
        title={t('residenceAlert.title', { year: ANNUAL_UPDATE_YEAR })}
        description={
          <>
            {!rentsConfirmed && <p className="fr-mb-1w">{t('residenceAlert.rents', { year: ANNUAL_UPDATE_YEAR })}</p>}
            {missingKeyInfo.length > 0 && (
              <>
                <p className="fr-mb-1w">{t('residenceAlert.keyInfo')}</p>
                <ul className="fr-mb-0">
                  {missingKeyInfo.map((item) => (
                    <li key={item}>{t(`keyInfo.${item}`)}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        }
      />
    </div>
  )
}
