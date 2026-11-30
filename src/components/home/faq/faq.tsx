import Button from '@codegouvfr/react-dsfr/Button'
import clsx from 'clsx'
import { getTranslations } from 'next-intl/server'
import { getFaqContents } from '~/components/faq/faq-content'
import { FaqQuestionsAnswers } from '~/components/faq/faq-questions-answers'
import { wpUrl } from '~/utils/wp-redirect'
import styles from './faq.module.css'

export const FAQSection = async () => {
  const [tHome, tFaqContents, tA11y] = await Promise.all([
    getTranslations('home'),
    getTranslations('faq.contents'),
    getTranslations('accessibility'),
  ])
  return (
    <section className={clsx('fr-container fr-flex fr-direction-column fr-align-items-center', styles.faqSection)}>
      <h2 className="fr-h1 fr-mb-0">{tHome('faq.title')}</h2>
      <div className={clsx(styles.faqContent, 'fr-border')}>
        <FaqQuestionsAnswers contents={getFaqContents(tFaqContents).slice(0, 5)} />
      </div>
      <Button
        size="large"
        priority="secondary"
        linkProps={{
          href: wpUrl('/foire-aux-questions/'),
          target: '_blank',
          rel: 'noopener noreferrer',
          // RGAA 6.1 : une URL absolue est ouverte par le DSFR dans une nouvelle fenêtre, qui doit être annoncée.
          'aria-label': tA11y('linkNewWindow', { label: tHome('faq.button') }),
        }}
      >
        {tHome('faq.button')}
      </Button>
    </section>
  )
}
