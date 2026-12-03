import clsx from 'clsx'
import { StudentAccommodationFavorite } from '~/components/student-space/favorites/student-accommodation-favorite'
import cardListStyles from '~/components/ui/card-list.module.css'
import { getFavorites } from '~/server/student/get-favorites'
import { getServerSession } from '~/services/better-auth'
import styles from './student-favorites.module.css'

export const StudentFavorites = async () => {
  const session = await getServerSession()
  const favorites = await getFavorites()

  return (
    <ul className={clsx('fr-raw-list', styles.container)}>
      {favorites.results.map(({ accommodation, application }) => (
        <li key={accommodation.slug} className={cardListStyles.item}>
          <StudentAccommodationFavorite accomodation={accommodation} user={session?.user} application={application} />
        </li>
      ))}
    </ul>
  )
}
