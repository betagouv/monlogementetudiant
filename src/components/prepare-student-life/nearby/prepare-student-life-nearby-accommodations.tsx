import Button from '@codegouvfr/react-dsfr/Button'
import clsx from 'clsx'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { AccomodationCard } from '~/components/find-student-accomodation/card/find-student-accomodation-card'
import cardListStyles from '~/components/ui/card-list.module.css'
import { getAccommodations } from '~/server/accommodations/get-accommodations'
import styles from './prepare-student-life-nearby-accommodations.module.css'

interface PrepareStudentLifeNearbyAccommodationsProps {
  bbox: {
    xmax: number
    xmin: number
    ymax: number
    ymin: number
  }
  name: string
}

export default async function PrepareStudentLifeNearbyAccommodations({ bbox, name }: PrepareStudentLifeNearbyAccommodationsProps) {
  const t = await getTranslations('prepareStudentLife')
  const formattedBbox = `${bbox.xmin},${bbox.ymin},${bbox.xmax},${bbox.ymax}`
  const accommodations = await getAccommodations({ bbox: formattedBbox })
  const accommodationsList = accommodations.results.slice(0, 6)
  return (
    <div className="primaryBackgroundColor">
      <div className={clsx('fr-container', styles.accommodationGridContainer, 'fr-pt-6w')}>
        <h1 className={clsx('h1', styles.whiteTitle)}>{t('nearbyAccommodationsTitle', { name })}</h1>
        <ul className={clsx('fr-raw-list', styles.accommodationGrid)}>
          {accommodationsList.map((accommodation) => (
            <li key={accommodation.id} className={cardListStyles.item}>
              <AccomodationCard accomodation={accommodation} titleAs="h2" />
            </li>
          ))}
        </ul>
        <Button className="whiteButton" priority="tertiary" style={{ marginBottom: '4rem', marginTop: '4rem' }}>
          <Link href={`/trouver-un-logement-etudiant/ville/${name}`}>{t('moreAccommodations')}</Link>
        </Button>
      </div>
    </div>
  )
}
