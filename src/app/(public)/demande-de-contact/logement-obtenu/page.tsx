import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { OutcomeSurveyForm } from '~/components/contacts/outcome-survey-form'
import { findOutcomeSurveyContext } from '~/server/contacts/outcome-survey'

export const dynamic = 'force-dynamic'

export const generateMetadata = async (): Promise<Metadata> => {
  const t = await getTranslations('contactOutcomeSurvey')
  return { title: t('pageTitle'), robots: { index: false, follow: false } }
}

export default async function ContactOutcomeSurveyPage({ searchParams }: { searchParams: Promise<{ jeton?: string | string[] }> }) {
  const { jeton } = await searchParams
  const t = await getTranslations('contactOutcomeSurvey')
  const token = typeof jeton === 'string' ? jeton : null
  const context = token ? await findOutcomeSurveyContext(token) : null

  if (!token || !context) {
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

  const residence = [context.residenceName, context.cityName].filter(Boolean).join(t('cityJoin'))

  return (
    <div className="fr-container fr-py-6w">
      <h1>{t('question')}</h1>
      <p className="fr-text--lead">
        {context.ownerName ? t('residenceWithOwner', { residence, owner: context.ownerName }) : t('residence', { residence })}
      </p>
      <OutcomeSurveyForm token={token} initialAnswer={context.housingObtained} />
      <p className="fr-text--sm fr-mt-4w">{t('purpose')}</p>
    </div>
  )
}
