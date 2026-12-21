'use client'

import { createModal } from '@codegouvfr/react-dsfr/Modal'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useOpenModalWhenDsfrReady } from '~/hooks/use-open-modal-when-dsfr-ready'
import { buildHref } from '~/utils/preserve-query-params'

const DISMISSED_KEY = 'jde-placement-survey-dismissed'
const SURVEY_PATH = '/bailleur/enquete-logements-mle'

const placementSurveyLoginModal = createModal({ id: 'placement-survey-login-modal', isOpenedByDefault: false })

export function PlacementSurveyLoginModal({ schoolYear }: { schoolYear: string }) {
  const t = useTranslations('bailleur.placementSurvey.loginModal')
  const pathname = usePathname()
  const searchParams = useSearchParams()

  useOpenModalWhenDsfrReady(
    () => {
      sessionStorage.setItem(DISMISSED_KEY, 'true')
      placementSurveyLoginModal.open()
    },
    () => pathname !== SURVEY_PATH && sessionStorage.getItem(DISMISSED_KEY) !== 'true',
    [pathname],
  )

  return (
    <placementSurveyLoginModal.Component
      title={t('title')}
      buttons={[
        { children: t('later'), priority: 'secondary' },
        { children: t('answer'), linkProps: { href: buildHref(SURVEY_PATH, searchParams) } },
      ]}
    >
      <p className="fr-mb-0">{t('description', { year: schoolYear })}</p>
    </placementSurveyLoginModal.Component>
  )
}
