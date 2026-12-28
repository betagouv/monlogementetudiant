import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { DeactivationReasonForm } from '~/components/contacts/deactivation-reason-form'
import { ZContactDeactivationReasonValue } from '~/schemas/contacts/deactivation-reason'
import { findContactDeactivationReason } from '~/server/bailleur/contact-deactivation-reason'

export const dynamic = 'force-dynamic'

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('contactDeactivationReason')
  return { title: t('pageTitle'), robots: { index: false, follow: false } }
}

type SearchParams = { jeton?: string | string[]; reponse?: string | string[] }

export default async function ContactDeactivationReasonPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { jeton, reponse } = await searchParams
  const t = await getTranslations('contactDeactivationReason')
  const token = typeof jeton === 'string' ? jeton : null
  const answer = token ? await findContactDeactivationReason(token) : null

  if (!token || !answer) {
    return (
      <div className="fr-container fr-py-6w">
        <h1>{t('pageTitle')}</h1>
        <Alert className="fr-mb-4w" severity="warning" title={t('invalidTitle')} description={t('invalidDescription')} />
        <Button priority="secondary" linkProps={{ href: '/' }}>
          {t('home')}
        </Button>
      </div>
    )
  }

  const requested = ZContactDeactivationReasonValue.safeParse(reponse)

  return (
    <div className="fr-container fr-py-6w">
      <h1>{t('pageTitle')}</h1>
      <DeactivationReasonForm
        token={token}
        ownerName={answer.ownerName}
        initialReason={answer.reason}
        requestedReason={requested.success ? requested.data : null}
      />
      <p className="fr-text--sm fr-mt-4w">{t('purpose')}</p>
    </div>
  )
}
