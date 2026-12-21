'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { AlertsLoginRequiredButton } from '~/components/auth/login-required-button'
import { trackEvent } from '~/lib/tracking'
import { useTRPCClient } from '~/server/trpc/client'
import styles from './accommodation-sticky-bar.module.css'

type TStickyBarAction = { type: 'externalOffer'; href: string } | { type: 'offerAnchor' } | { type: 'createAlert' }

interface AccommodationStickyBarProps {
  title: string
  managerName?: string
  action: TStickyBarAction
  isAuthenticated: boolean
  slug: string
  galleryEndId: string
  offerBlockId: string
}

export const AccommodationStickyBar = ({
  title,
  managerName,
  action,
  isAuthenticated,
  slug,
  galleryEndId,
  offerBlockId,
}: AccommodationStickyBarProps) => {
  const t = useTranslations('accomodation.stickyBar')
  const tA11y = useTranslations('accessibility')
  const trpcClient = useTRPCClient()
  const [isGalleryPassed, setIsGalleryPassed] = useState(false)
  const [isOfferBlockReached, setIsOfferBlockReached] = useState(false)

  useEffect(() => {
    const galleryEnd = document.getElementById(galleryEndId)
    const offerBlock = document.getElementById(offerBlockId)
    if (!galleryEnd || !offerBlock) return

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const isAbove = entry.boundingClientRect.top < 0
        if (entry.target === galleryEnd) setIsGalleryPassed(!entry.isIntersecting && isAbove)
        if (entry.target === offerBlock) setIsOfferBlockReached(entry.isIntersecting || isAbove)
      }
    })
    observer.observe(galleryEnd)
    observer.observe(offerBlock)
    return () => observer.disconnect()
  }, [galleryEndId, offerBlockId])

  if (!isGalleryPassed || isOfferBlockReached) return null

  const handleConsultOffer = () => {
    trackEvent({ category: 'Logement', action: 'consulter offre', name: slug })
    trpcClient.tracking.logConsultOffer.mutate({ accommodationSlug: slug }).catch(() => undefined)
  }

  return (
    <div className={clsx(styles.bar, 'fr-hidden-md')}>
      <div className={styles.infos}>
        <span className="fr-text--sm fr-text--bold fr-mb-0">{title}</span>
        {managerName && (
          <span className={clsx(styles.manager, 'fr-text--xs fr-text-mention--grey fr-mb-0')}>{t('proposedBy', { managerName })}</span>
        )}
      </div>
      {action.type === 'createAlert' &&
        (isAuthenticated ? (
          <Button size="small" className={styles.button} linkProps={{ href: '/mon-espace/alertes' }}>
            {t('createAlert')}
          </Button>
        ) : (
          <AlertsLoginRequiredButton size="small" className={styles.button}>
            {t('createAlert')}
          </AlertsLoginRequiredButton>
        ))}
      {action.type === 'externalOffer' && (
        <Button
          size="small"
          className={styles.button}
          linkProps={{
            href: action.href,
            target: '_blank',
            rel: 'noopener noreferrer',
            onClick: handleConsultOffer,
            'aria-label': tA11y('linkNewWindow', { label: t('seeOffer') }),
          }}
        >
          {t('seeOffer')}
        </Button>
      )}
      {action.type === 'offerAnchor' && (
        <Button size="small" className={styles.button} linkProps={{ href: `#${offerBlockId}` }}>
          {t('seeOffer')}
        </Button>
      )}
    </div>
  )
}
