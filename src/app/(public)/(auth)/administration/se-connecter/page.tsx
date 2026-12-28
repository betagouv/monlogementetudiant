import clsx from 'clsx'
import Image from 'next/image'
import { ProConnectSignIn } from '~/components/administration/proconnect-sign-in'
import background from '~/images/connexion.svg'
import authStyles from '../../auth.module.css'

export const metadata = {
  title: 'Connexion Administration',
  robots: { index: false, follow: false },
}

interface AdminLoginPageProps {
  searchParams: Promise<{ error?: string }>
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  const { error } = await searchParams
  return (
    <>
      <div className={authStyles.imageContainer}>
        <Image className={authStyles.image} src={background} alt="" priority quality={100} />
      </div>
      <div className={clsx(authStyles.container, 'fr-container')}>
        <h1>Se connecter à l'Espace Administration</h1>
        <p>Espace réservé à l'équipe Mon Logement Étudiant. La connexion se fait uniquement avec ProConnect.</p>
        <ProConnectSignIn hasError={Boolean(error)} />
      </div>
    </>
  )
}
