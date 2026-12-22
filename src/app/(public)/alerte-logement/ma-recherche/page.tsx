import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { SearchOutcomeForm } from '~/components/alerts/search-outcome-form'
import { ZSearchOutcomeAnswerValue } from '~/schemas/alerts/search-outcome'
import { findSearchOutcome } from '~/server/student/search-outcome'

export const dynamic = 'force-dynamic'

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('searchOutcome')
  return { title: t('pageTitle'), robots: { index: false, follow: false } }
}

type SearchParams = { jeton?: string | string[]; reponse?: string | string[] }

export default async function SearchOutcomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { jeton, reponse } = await searchParams
  const t = await getTranslations('searchOutcome')
  const token = typeof jeton === 'string' ? jeton : null
  const outcome = token ? await findSearchOutcome(token) : null

  if (!token || !outcome) {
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

  const requested = ZSearchOutcomeAnswerValue.safeParse(reponse)

  return (
    <div className="fr-container fr-py-6w">
      <h1>{t('pageTitle')}</h1>
      <SearchOutcomeForm token={token} initialAnswer={outcome.answer} requestedAnswer={requested.success ? requested.data : null} />
      <p className="fr-text--sm fr-mt-4w">{t('purpose')}</p>
    </div>
  )
}
