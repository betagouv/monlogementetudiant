'use client'

import Badge from '@codegouvfr/react-dsfr/Badge'
import Button from '@codegouvfr/react-dsfr/Button'
import Card, { CardProps } from '@codegouvfr/react-dsfr/Card'
import { useTranslations } from 'next-intl'
import { useId, useState } from 'react'
import { tss } from 'tss-react'
import { TAccomodationDetails } from '~/schemas/accommodations/accommodations'
import { TGetAccomodationsResponse } from '~/schemas/accommodations/get-accommodations'
import { getAccommodationPath } from '~/utils/get-accommodation-url'

export const NearbyAccommodations = ({
  nearbyAccommodations,
  accommodation,
}: {
  nearbyAccommodations: TGetAccomodationsResponse
  accommodation: TAccomodationDetails
}) => {
  const { classes } = useStyles()
  const t = useTranslations('accomodation')
  const [currentIndex, setCurrentIndex] = useState(0)
  const id = useId()
  const nearbyFeatures = nearbyAccommodations.results.filter((feature) => feature.id !== accommodation.id)
  if (nearbyFeatures.length === 0) {
    return null
  }
  const carouselTitleId = `${id}-title`
  const slideTitleId = `${id}-slide-title`

  const maxIndex = nearbyFeatures.length - 1
  const handlePrevious = () => setCurrentIndex((prev) => (prev > 0 ? prev - 1 : maxIndex))
  const handleNext = () => setCurrentIndex((prev) => (prev < maxIndex ? prev + 1 : 0))
  const currentFeature = nearbyFeatures[currentIndex]
  const hasImage = !!currentFeature?.imagesUrls?.[0]
  const nbTotalApartments = currentFeature?.nbTotalApartments

  const cardProps = {
    background: true,
    border: true,
    badge: currentFeature.priceMin ? <Badge severity="new" noIcon>{`${currentFeature.priceMin}€`}</Badge> : undefined,
    desc: <>{nbTotalApartments && <span className="ri-community-line">{t('nearby.count', { count: nbTotalApartments })}</span>}</>,
    enlargeLink: true,
    horizontal: true,
    ...(hasImage
      ? {
          // RGAA 1.2 : image décorative, le nom de la résidence est déjà porté par le titre de la carte.
          imageAlt: '',
          imageUrl: currentFeature?.imagesUrls?.[0] ?? '',
        }
      : {}),
    linkProps: {
      href: getAccommodationPath(currentFeature.city, currentFeature.slug),
    },
    size: 'small' as const,
    title: <span id={slideTitleId}>{currentFeature?.name}</span>,
    titleAs: 'h5' as const,
  } as CardProps & (typeof hasImage extends true ? CardProps.WithImageLink : CardProps.WithoutImage)

  return (
    // RGAA 7.1 : motif « carousel » ARIA — conteneur et diapositive restitués comme des groupes nommés.
    <div role="group" aria-roledescription="carousel" aria-labelledby={carouselTitleId}>
      <div className={classes.nearbySection}>
        <p id={carouselTitleId} className={classes.nearbyTitle}>
          {t('nearby.title')}
        </p>
        <div className={classes.buttonGroup}>
          <Button
            size="small"
            onClick={handlePrevious}
            iconId="ri-arrow-left-s-line"
            priority="tertiary"
            title={t('nearby.buttons.previous')}
          />
          <Button size="small" onClick={handleNext} iconId="ri-arrow-right-s-line" priority="tertiary" title={t('nearby.buttons.next')} />
        </div>
      </div>
      <div aria-live="polite">
        <div key={currentFeature.id} role="group" aria-roledescription="slide" aria-labelledby={slideTitleId}>
          <Card {...cardProps} />
        </div>
      </div>
    </div>
  )
}

const useStyles = tss.create({
  buttonGroup: {
    display: 'flex',
    gap: '1rem',
  },
  nearbySection: {
    alignItems: 'center',
    display: 'flex',
    justifyContent: 'space-between',
    margin: '1rem 0',
  },
  nearbyTitle: {
    margin: 0,
  },
})
