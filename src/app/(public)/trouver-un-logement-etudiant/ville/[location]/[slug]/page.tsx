export const dynamic = 'force-dynamic'
export const revalidate = 0

import { RiIconClassName } from '@codegouvfr/react-dsfr'
import { Breadcrumb } from '@codegouvfr/react-dsfr/Breadcrumb'
import { Tag, TagProps } from '@codegouvfr/react-dsfr/Tag'
import { HydrationBoundary } from '@tanstack/react-query'
import clsx from 'clsx'
import { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { Suspense } from 'react'
import { AccommodationAvailability } from '~/app/(public)/trouver-un-logement-etudiant/ville/[location]/[slug]/accommodation-availability'
import AccommodationDescription from '~/app/(public)/trouver-un-logement-etudiant/ville/[location]/[slug]/accommodation-description'
import { AccommodationEquipments } from '~/app/(public)/trouver-un-logement-etudiant/ville/[location]/[slug]/accommodation-equipments'
import { AccommodationLocalisation } from '~/app/(public)/trouver-un-logement-etudiant/ville/[location]/[slug]/accommodation-localisation'
import AccommodationMap from '~/app/(public)/trouver-un-logement-etudiant/ville/[location]/[slug]/accommodation-map'
import { AccommodationResidence } from '~/app/(public)/trouver-un-logement-etudiant/ville/[location]/[slug]/accommodation-residence'
import { AccommodationVirtualTour } from '~/app/(public)/trouver-un-logement-etudiant/ville/[location]/[slug]/accommodation-virtual-tour'
import { AccommodationCrousAlert } from '~/components/accommodation/accommodation-crous-alert'
import { AccommodationImages } from '~/components/accommodation/accommodation-images'
import { NearbyAccommodations } from '~/components/accommodation/nearby-accommodations'
import { AccommodationStickyBar } from '~/components/accommodation/sticky-bar/accommodation-sticky-bar'
import { SaveAccommodationFavoriteButton } from '~/components/favorites/save-accommodation-favorite-button'
import { getAvailabilityTitle } from '~/components/find-student-accomodation/owner-details/get-availability-title'
import { OwnerDetails } from '~/components/find-student-accomodation/owner-details/owner-details'
import { OwnerLandingLink } from '~/components/find-student-accomodation/owner-landing-link'
import { JsonLd } from '~/components/seo/json-ld'
import { getAvailableApartmentTypes } from '~/enums/apartment-type'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import { EResidenceType, RESIDENCE_TYPE_MESSAGE_KEYS } from '~/enums/residence-type'
import { getCanonicalUrl } from '~/utils/canonical'
import { formatCityWithPreposition } from '~/utils/french-contraction'
import { getDisplayedUpdateDate } from '~/utils/last-availability-update'
import { buildBreadcrumbSchema, buildLodgingSchema } from '~/utils/schema'
import { AccommodationViewTracker } from './accommodation-view-tracker'
import { getAccommodationBreadcrumbItems, getAccommodationLodgingData } from './get-accommodation-json-ld'
import { getAccommodationPageContext } from './get-accommodation-page-context'
import styles from './logement.module.css'
import { NearbyEtablissementsSection } from './nearby-etablissements-section'

const STICKY_BAR_START_ID = 'debut-fiche'
const OFFER_BLOCK_ID = 'offre-residence'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const { accommodation } = await getAccommodationPageContext(slug)
  const [t, locale] = await Promise.all([getTranslations('metadata'), getLocale()])
  const cityFormatted = formatCityWithPreposition(locale, 'à', accommodation.city)

  return {
    title: t('accommodation.title', { name: accommodation.name, cityFormatted }),
    description: t('accommodation.description', { name: accommodation.name, cityFormatted }),
    // Le segment ville est décoratif dans cette route : on ancre la canonique sur le slug de la
    // ville, pour ne pas déclarer une URL différente selon le lien emprunté (nom, nom accentué…).
    alternates: { canonical: getCanonicalUrl(`/trouver-un-logement-etudiant/ville/${accommodation.citySlug}/${slug}`) },
  }
}

export default async function AccommodationPage({ params }: { params: Promise<{ slug: string; location: string }> }) {
  const t = await getTranslations('accomodation')
  const commonT = await getTranslations()
  const breadcrumbT = await getTranslations('breadcrumbs')
  const locale = await getLocale()
  const { slug } = await params
  const { accommodation, cityBbox, dehydratedState, latitude, longitude, nbAvailable, nearbyAccommodations, user } =
    await getAccommodationPageContext(slug)

  const { address, city, imagesUrls, name, owner, postalCode, externalUrl, updatedAt, acceptWaitingList, virtualTourUrl } = accommodation

  const citySearchUrl = `/trouver-un-logement-etudiant/ville/${encodeURIComponent(city)}?vue=carte&bbox=${cityBbox.west},${cityBbox.south},${cityBbox.east},${cityBbox.north}`
  const tags: TagProps[] = [
    ...[
      {
        iconId: 'ri-map-pin-2-line' as RiIconClassName,
        children: city,
        linkProps: { href: citySearchUrl },
      },
    ],
    ...(accommodation.priceMin ? [{ children: t('tags.priceFrom', { price: accommodation.priceMin }) }] : []),
    ...(accommodation.typologies.t1 || accommodation.typologies.t1_bis
      ? [{ iconId: 'ri-user-line' as RiIconClassName, children: t('tags.studio') }]
      : []),
    ...(accommodation.nbColivingApartments ? [{ iconId: 'ri-group-line' as RiIconClassName, children: t('tags.shared') }] : []),
    ...(accommodation.nbAccessibleApartments ? [{ iconId: 'ri-wheelchair-line' as RiIconClassName, children: t('tags.accessible') }] : []),
  ]

  // Les disponibilités Crous ne sont publiées que sur trouverunlogement.lescrous.fr : celles d'un import éventuel
  // ne sont pas affichées.
  const displayedNbAvailable = accommodation.isCrous ? null : nbAvailable
  const ownerLandingUrl = owner?.landingUrl ?? null
  const contactMode = owner?.contactMode ?? EOwnerContactMode.NONE
  const ownerUrl = externalUrl || owner?.url
  const stickyBarTitle = await getAvailabilityTitle({
    isCrous: accommodation.isCrous ?? false,
    nbAvailable: displayedNbAvailable,
    nbTotalApartments: accommodation.nbTotalApartments ?? null,
  })
  const stickyBarAction =
    displayedNbAvailable === 0
      ? ({ type: 'createAlert' } as const)
      : ownerUrl && contactMode === EOwnerContactMode.NONE
        ? ({ type: 'externalOffer', href: ownerUrl } as const)
        : ({ type: 'offerAnchor' } as const)
  const cityFormatted = formatCityWithPreposition(locale, 'à', city)
  const breadCrumbTitle = commonT('breadcrumbs.accommodationTitle', { name, cityFormatted })
  const isRSJAorFJT =
    accommodation.residenceType === EResidenceType.SOCIALE_JEUNES_ACTIFS ||
    accommodation.residenceType === EResidenceType.JEUNES_TRAVAILLEURS

  const addressList =
    accommodation.addresses && accommodation.addresses.length > 0
      ? accommodation.addresses
      : [{ address, city, postalCode, isMain: true, latitude, longitude }]

  const mapPositions: [number, number][] = (() => {
    const fromAddresses = addressList
      .filter((a): a is typeof a & { latitude: number; longitude: number } => a.latitude != null && a.longitude != null)
      .map((a): [number, number] => [a.latitude, a.longitude])
    return fromAddresses.length > 0 ? fromAddresses : [[latitude, longitude]]
  })()

  const breadcrumbItems = getAccommodationBreadcrumbItems(breadcrumbT, locale, name, city, slug)
  const lodgingData = getAccommodationLodgingData({
    name,
    address,
    city,
    postalCode: postalCode,
    latitude,
    longitude,
    imagesUrls: imagesUrls,
    priceMin: accommodation.priceMin,
    priceMax: accommodation.priceMax,
    description: accommodation.tagline,
    slug,
  })

  return (
    <HydrationBoundary state={dehydratedState}>
      <AccommodationViewTracker accommodationId={accommodation.id} />
      <JsonLd data={[buildBreadcrumbSchema(breadcrumbItems), buildLodgingSchema(lodgingData)]} />
      <div className="fr-container-md">
        <div className="fr-px-2w fr-px-md-0">
          <Breadcrumb
            currentPageLabel={breadCrumbTitle}
            homeLinkProps={{ href: '/' }}
            segments={[
              {
                label: commonT('breadcrumbs.findAccomodationWithLocation', { locationFormatted: cityFormatted }),
                linkProps: {
                  href: citySearchUrl,
                },
              },
            ]}
            classes={{ root: 'fr-mt-0 fr-mb-2w fr-pt-4w' }}
          />
          <div className="fr-flex fr-direction-column fr-direction-md-row fr-justify-content-space-between fr-align-items-md-start fr-mb-2w fr-mb-md-0">
            <div className="fr-col-md-10">
              <h1 className="fr-h2">{t('title', { cityFormatted, title: name })}</h1>
            </div>
            <SaveAccommodationFavoriteButton slug={slug} withLabel user={user} />
          </div>
          {accommodation.isCrous && <AccommodationCrousAlert />}
        </div>
        <div className={styles.container}>
          <div className={styles.infosContainer}>
            <div id={STICKY_BAR_START_ID} />
            {imagesUrls && imagesUrls.length > 0 && <AccommodationImages images={imagesUrls} title={name} />}
            <div className={styles.section}>
              {accommodation.residenceType && isRSJAorFJT && (
                <span className={clsx(styles.accommodationType, 'fr-text--bold fr-text--uppercase')}>
                  {t(`residenceTypes.${RESIDENCE_TYPE_MESSAGE_KEYS[accommodation.residenceType]}`)}
                </span>
              )}

              <h2>{name}</h2>
              <div className={styles.tagContainer}>
                {tags.map((t) => (
                  <Tag key={t.children as string} {...t}>
                    {t.children}
                  </Tag>
                ))}
              </div>
              {owner && ownerLandingUrl && (
                <p className="fr-mt-3w fr-mb-0">
                  {t.rich('managedBy', {
                    managerName: owner.name,
                    manager: (chunks) => (
                      <OwnerLandingLink href={ownerLandingUrl} accommodationSlug={slug}>
                        {chunks}
                      </OwnerLandingLink>
                    ),
                  })}
                </p>
              )}
            </div>
            <AccommodationAvailability nbAvailable={displayedNbAvailable} acceptWaitingList={acceptWaitingList} />
            <AccommodationResidence accommodation={accommodation} />
            <AccommodationVirtualTour url={virtualTourUrl} />
            <AccommodationEquipments accommodation={accommodation} />
            <AccommodationLocalisation addresses={addressList} positions={mapPositions} city={city} citySlug={accommodation.citySlug} />
            <Suspense fallback={null}>
              <NearbyEtablissementsSection codePostal={postalCode} lat={latitude} lng={longitude} />
            </Suspense>
            <AccommodationDescription
              title={name}
              tagline={accommodation.tagline}
              locationAndProximity={accommodation.locationAndProximity}
              servicesAndEquipment={accommodation.servicesAndEquipment}
              receptionAndContact={accommodation.receptionAndContact}
              practicalInfo={accommodation.practicalInfo}
              otherInformation={accommodation.otherInformation}
            />
          </div>
          <div className="fr-hidden-sm">{<AccommodationMap positions={mapPositions} />}</div>
          <div className={clsx('fr-mt-2w fr-mt-md-0 fr-px-2w fr-px-md-0', styles.stickyColumn)}>
            <div id={OFFER_BLOCK_ID} className={styles.offerBlock}>
              <OwnerDetails
                updatedAt={getDisplayedUpdateDate(accommodation.typologies, updatedAt)}
                phoneNumber={accommodation.phoneNumber}
                isCrous={accommodation.isCrous ?? false}
                acceptWaitingList={acceptWaitingList}
                rejectsOverMaxAge={accommodation.rejectsOverMaxAge ?? false}
                owner={owner}
                nbAvailable={displayedNbAvailable}
                nbTotalApartments={accommodation.nbTotalApartments ?? null}
                externalUrl={externalUrl}
                title={name}
                location={city}
                slug={slug}
                isAuthenticated={!!user}
                user={user}
                accommodationSlug={slug}
                availableApartmentTypes={getAvailableApartmentTypes(accommodation.typologies)}
                contactMode={contactMode}
              />
            </div>
            <NearbyAccommodations nearbyAccommodations={nearbyAccommodations} accommodation={accommodation} />
          </div>
        </div>
      </div>
      <AccommodationStickyBar
        title={stickyBarTitle}
        availability={accommodation.isCrous || displayedNbAvailable === null ? null : displayedNbAvailable > 0 ? 'available' : 'none'}
        managerName={owner?.name}
        action={stickyBarAction}
        isAuthenticated={!!user}
        slug={slug}
        startMarkerId={STICKY_BAR_START_ID}
        offerBlockId={OFFER_BLOCK_ID}
      />
    </HydrationBoundary>
  )
}
