import clsx from 'clsx'
import type { Metadata } from 'next'
import Image from 'next/image'
import { getTranslations } from 'next-intl/server'
import { ProConnectSignIn } from '~/components/administration/proconnect-sign-in'
import background from '~/images/connexion.svg'
import authStyles from '../../auth.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('login.admin')
  return { title: t('metaTitle'), robots: { index: false, follow: false } }
}

interface AdminLoginPageProps {
  searchParams: Promise<{ error?: string }>
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  const [{ error }, t] = await Promise.all([searchParams, getTranslations('login.admin')])
  return (
    <>
      <div className={authStyles.imageContainer}>
        <Image className={authStyles.image} src={background} alt="" priority quality={100} />
      </div>
      <div className={clsx(authStyles.container, 'fr-container')}>
        <h1>{t('title')}</h1>
        <p>{t('description')}</p>
        <ProConnectSignIn hasError={Boolean(error)} />
      </div>
    </>
  )
}
