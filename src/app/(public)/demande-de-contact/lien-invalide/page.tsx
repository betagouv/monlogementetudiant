import Alert from '@codegouvfr/react-dsfr/Alert'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { ResendContactConfirmation } from './resend-contact-confirmation'

export const dynamic = 'force-dynamic'

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('contactConfirmationLink')
  return { title: t('pageTitle'), robots: { index: false, follow: false } }
}

export default async function ContactConfirmationLinkInvalidPage({ searchParams }: { searchParams: Promise<{ jeton?: string }> }) {
  const { jeton } = await searchParams
  const t = await getTranslations('contactConfirmationLink')

  return (
    <div className="fr-container fr-py-6w">
      <h1>{t('pageTitle')}</h1>
      <Alert className="fr-mb-4w" severity="warning" title={t('invalidTitle')} description={t('invalidDescription')} />
      {jeton ? <ResendContactConfirmation token={jeton} /> : null}
    </div>
  )
}
