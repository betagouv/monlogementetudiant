import Accordion from '@codegouvfr/react-dsfr/Accordion'
import Button from '@codegouvfr/react-dsfr/Button'
import { clsx } from 'clsx'
import { getTranslations } from 'next-intl/server'
import { WrapperSimulator } from '~/app/(public)/simuler-mes-aides-au-logement/wrapper-simulator'
import { getGlobalQuestionsAnswers } from '~/server/questions-answers/get-global-questions-answers'
import { getCanonicalUrl, getDefaultOgImage } from '~/utils/canonical'
import { wpUrl } from '~/utils/wp-redirect'
import styles from './simuler-mes-aides-au-logement.module.css'

export const generateMetadata = async () => {
  const t = await getTranslations('metadata')
  return {
    title: t('simulateAids.title'),
    description: t('simulateAids.description'),
    alternates: { canonical: getCanonicalUrl('/simuler-mes-aides-au-logement') },
    openGraph: {
      title: t('simulateAids.title'),
      description: t('simulateAids.description'),
      siteName: 'Mon Logement Étudiant',
      locale: 'fr_FR',
      type: 'website',
      images: getDefaultOgImage(),
    },
    twitter: {
      card: 'summary_large_image' as const,
    },
  }
}

export default async function SimulateAccommodationAids() {
  const [questionsAnswers, t, tFaq, tA11y] = await Promise.all([
    getGlobalQuestionsAnswers(),
    getTranslations('simulator.faq'),
    getTranslations('faq'),
    getTranslations('accessibility'),
  ])
  return (
    <>
      <WrapperSimulator />

      <div className={clsx('primaryBackgroundColor', styles.faqSection)}>
        <div className="fr-container">
          <div className={clsx('fr-col-md-12', styles.faqContainer)}>
            <div className={clsx('fr-col-md-4', styles.faqTitleContainer)}>
              <h2 className={styles.faqTitle}>{t.rich('title', { br: () => <br /> })}</h2>
              <div className={styles.faqButtonContainer}>
                <Button
                  iconId="ri-question-line"
                  className="whiteButton"
                  priority="secondary"
                  linkProps={{
                    href: wpUrl('/foire-aux-questions/'),
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    // RGAA 6.1 : une URL absolue est ouverte par le DSFR dans une nouvelle fenêtre, qui doit être annoncée.
                    'aria-label': tA11y('linkNewWindow', { label: tFaq('title') }),
                  }}
                >
                  {tFaq('title')}
                </Button>
              </div>
            </div>
            <div className="fr-col-md-8">
              <div className={clsx('fr-accordions-group', styles.faqContent)}>
                {questionsAnswers.map((qa, index) => (
                  <Accordion key={index} label={qa.title_fr}>
                    <div dangerouslySetInnerHTML={{ __html: qa.content_fr }} />
                  </Accordion>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
