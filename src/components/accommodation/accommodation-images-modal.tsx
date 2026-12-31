'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import { useTranslations } from 'next-intl'
import { useId, useState } from 'react'
import { MediaImage } from '~/components/ui/media-image'
import { accommodationPicturesModal, photoAlt } from './accommodation-images'

export const AccommodationImagesModal = ({ children, images, title }: { children: React.ReactNode; images: string[]; title: string }) => {
  const t = useTranslations('accomodation.images')
  const [currentImage, setCurrentImage] = useState(0)
  const slideTitleId = `${useId()}-slide-title`
  return (
    <>
      {children}
      <accommodationPicturesModal.Component title={title} size="large">
        <div role="group" aria-roledescription="carousel" aria-labelledby={`fr-modal-title-${accommodationPicturesModal.id}`}>
          <div
            className="fr-flex fr-direction-column fr-align-items-center fr-flex-gap-4v"
            role="group"
            aria-roledescription="slide"
            aria-labelledby={slideTitleId}
          >
            <div style={{ position: 'relative', width: '100%', height: '50vh' }}>
              <MediaImage
                src={images[currentImage]}
                alt={photoAlt(t, currentImage + 1, images.length, title)}
                fill
                style={{ objectFit: 'contain' }}
              />
            </div>
            <p id={slideTitleId} role="status" aria-live="polite" className="fr-sr-only">
              {t('photoStatus', { index: currentImage + 1, total: images.length })}
            </p>
          </div>
          {images.length > 1 && (
            <div className="fr-flex fr-border-top fr-justify-content-center fr-align-items-center fr-flex-gap-4v">
              <div className="fr-flex fr-flex-gap-4v fr-mt-4w">
                <Button
                  iconId="ri-arrow-left-line"
                  priority="secondary"
                  title={t('previousImage')}
                  onClick={() => setCurrentImage(currentImage - 1)}
                  disabled={currentImage === 0}
                />
                <Button
                  iconId="ri-arrow-right-line"
                  priority="secondary"
                  title={t('nextImage')}
                  onClick={() => setCurrentImage(currentImage + 1)}
                  disabled={currentImage === images.length - 1}
                />
              </div>
            </div>
          )}
        </div>
      </accommodationPicturesModal.Component>
    </>
  )
}
