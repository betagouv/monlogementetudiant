'use client'

import Badge from '@codegouvfr/react-dsfr/Badge'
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
  availability: 'available' | 'none' | null
  managerName?: string
  action: TStickyBarAction
  isAuthenticated: boolean
  slug: string
  startMarkerId: string
  offerBlockId: string
}

export const AccommodationStickyBar = ({
  title,
  availability,
  managerName,
  action,
  isAuthenticated,
  slug,
  startMarkerId,
  offerBlockId,
}: AccommodationStickyBarProps) => {
  const t = useTranslations('accomodation.stickyBar')
  const tA11y = useTranslations('accessibility')
  const trpcClient = useTRPCClient()
  const [isStartPassed, setIsStartPassed] = useState(false)
  const [isOfferBlockReached, setIsOfferBlockReached] = useState(false)

  useEffect(() => {
    const startMarker = document.getElementById(startMarkerId)
    const offerBlock = document.getElementById(offerBlockId)
    if (!startMarker || !offerBlock) return

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const isAbove = entry.boundingClientRect.top < 0
        if (entry.target === startMarker) setIsStartPassed(!entry.isIntersecting && isAbove)
        if (entry.target === offerBlock) setIsOfferBlockReached(entry.isIntersecting || isAbove)
      }
    })
    observer.observe(startMarker)
    observer.observe(offerBlock)
    return () => observer.disconnect()
  }, [startMarkerId, offerBlockId])

  if (!isStartPassed || isOfferBlockReached) return null

  const handleConsultOffer = () => {
    trackEvent({ category: 'Logement', action: 'consulter offre', name: slug })
    trpcClient.tracking.logConsultOffer.mutate({ accommodationSlug: slug }).catch(() => undefined)
  }

  return (
    <div className={clsx(styles.bar, 'fr-hidden-md')}>
      <div className={styles.infos}>
        {availability ? (
          <Badge small noIcon severity={availability === 'available' ? 'success' : 'error'} className={styles.badge}>
            {title}
          </Badge>
        ) : (
          <span className="fr-text--md fr-text--bold fr-mb-0">{title}</span>
        )}
        {managerName && (
          <span className={clsx(styles.manager, 'fr-text--xs fr-text-mention--grey fr-mb-0')}>{t('proposedBy', { managerName })}</span>
        )}
      </div>
      {action.type === 'createAlert' &&
        (isAuthenticated ? (
          <Button className={styles.button} linkProps={{ href: '/mon-espace/alertes' }}>
            {t('createAlert')}
          </Button>
        ) : (
          <AlertsLoginRequiredButton className={styles.button}>{t('createAlert')}</AlertsLoginRequiredButton>
        ))}
      {action.type === 'externalOffer' && (
        <Button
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
        <Button className={styles.button} linkProps={{ href: `#${offerBlockId}` }}>
          {t('seeOffer')}
        </Button>
      )}
    </div>
  )
}
