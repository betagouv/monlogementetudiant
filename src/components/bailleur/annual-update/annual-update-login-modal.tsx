'use client'

import { createModal } from '@codegouvfr/react-dsfr/Modal'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useOpenModalWhenDsfrReady } from '~/hooks/use-open-modal-when-dsfr-ready'
import { buildHref } from '~/utils/preserve-query-params'

const DISMISSED_KEY = 'jde-annual-update-dismissed'
const ANNUAL_UPDATE_PATH = '/bailleur/mise-a-jour-annuelle'
const START_PATH = `${ANNUAL_UPDATE_PATH}/suivante`

const annualUpdateLoginModal = createModal({ id: 'annual-update-login-modal', isOpenedByDefault: false })

export function AnnualUpdateLoginModal({ year }: { year: number }) {
  const t = useTranslations('bailleur.annualUpdate.loginModal')
  const pathname = usePathname()
  const searchParams = useSearchParams()

  useOpenModalWhenDsfrReady(
    () => {
      sessionStorage.setItem(DISMISSED_KEY, 'true')
      annualUpdateLoginModal.open()
    },
    () => !pathname.startsWith(ANNUAL_UPDATE_PATH) && sessionStorage.getItem(DISMISSED_KEY) !== 'true',
    [pathname],
  )

  return (
    <annualUpdateLoginModal.Component
      title={t('title', { year })}
      buttons={[
        { children: t('later'), priority: 'secondary' },
        { children: t('update'), linkProps: { href: buildHref(START_PATH, searchParams) } },
      ]}
    >
      <p className="fr-mb-0">{t('description', { year })}</p>
    </annualUpdateLoginModal.Component>
  )
}
