import { colors } from '@codegouvfr/react-dsfr'
import { getTranslations } from 'next-intl/server'
import { CrousAlertSection } from '~/components/home/alert/crous-alert-section'
import { CitiesSection } from '~/components/home/cities/cities'
import { FacilitateSection } from '~/components/home/facilitate/facilitate'
import { FAQSection } from '~/components/home/faq/faq'
import { FeaturesSection } from '~/components/home/features/features'
import { HeroSection } from '~/components/home/hero-section/hero-section'
import { NewsSection } from '~/components/home/news/news'
import { PartnersSection } from '~/components/home/partners/partners'
import { SocialLandlordsPartnersSection } from '~/components/home/social-landlords-partners/social-landlords-partners'
import { env } from '~/server/env'
import { getCanonicalUrl, getDefaultOgImage } from '~/utils/canonical'

export const generateMetadata = async () => {
  const t = await getTranslations('metadata')
  return {
    description: t('home.description'),
    title: { absolute: t('home.title') },
    robots: {
      index: env.NEXT_PUBLIC_APP_ENV === 'production',
      follow: env.NEXT_PUBLIC_APP_ENV === 'production',
    },
    alternates: { canonical: getCanonicalUrl() },
    openGraph: {
      title: t('home.title'),
      description: t('home.description'),
      siteName: 'Mon Logement Étudiant',
      locale: 'fr_FR',
      type: 'website',
      images: getDefaultOgImage(),
    },
    twitter: {
      card: 'summary_large_image' as const,
    },
  }
}

export default async function Home() {
  return (
    <>
      <div
        style={{
          backgroundColor: colors.decisions.background.alt.blueFrance.default,
        }}
      >
        <HeroSection />
        {/* TODO REACTIVATE IN 2K27 WITH NEW DATES
        <AlertSection /> */}
        <CrousAlertSection />
        <FeaturesSection />
        <CitiesSection />
      </div>
      <PartnersSection />
      <FacilitateSection />
      <NewsSection />
      <SocialLandlordsPartnersSection />
      <FAQSection />
    </>
  )
}
