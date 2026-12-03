import { getTranslations } from 'next-intl/server'
import { FC } from 'react'
import { AlertsLoginRequiredButton } from '~/components/auth/login-required-button'
import { BrandTop } from '~/components/ui/brand-top'
import { Banner } from '~/components/ui/header/banner/banner'
import { DsfrHeader } from '~/components/ui/header/dsfr-header'
import { HeaderQuickAccessButton } from '~/components/ui/header/header-quick-access-button'
import { HeaderNavigation } from '~/components/ui/header/navigation'
import { UserConnectedDropdown } from '~/components/ui/header/user-connected-dropdown'
import { UserSignInDropdown } from '~/components/ui/header/user-sign-in-dropdown'
import { getServerSession } from '~/services/better-auth'
import { wpUrl } from '~/utils/wp-redirect'

type CommonHeaderProps = {
  withNavigation?: boolean
}

export const CommonHeader: FC<CommonHeaderProps> = async ({ withNavigation = true }) => {
  const t = await getTranslations()
  const auth = await getServerSession()

  return (
    <div>
      <DsfrHeader
        homeLinkProps={{
          href: '/',
          title: t('metadata.home.title'),
        }}
        quickAccessItems={[
          <HeaderQuickAccessButton
            key="faq-cta"
            priority="tertiary no outline"
            iconId="ri-question-line"
            linkProps={{ href: wpUrl('/foire-aux-questions/'), target: '_self' }}
          >
            {t('navigation.faq')}
          </HeaderQuickAccessButton>,
          ...(!auth?.user || auth.user.role === 'user'
            ? [
                auth?.user ? (
                  <HeaderQuickAccessButton
                    priority="tertiary no outline"
                    key="alerts-cta"
                    iconId="ri-notification-3-line"
                    linkProps={{ href: '/mon-espace/alertes', target: '_self' }}
                  >
                    {t('header.alerts')}
                  </HeaderQuickAccessButton>
                ) : (
                  <AlertsLoginRequiredButton priority="tertiary no outline" key="alerts-cta" iconId="ri-notification-3-line">
                    {t('header.alerts')}
                  </AlertsLoginRequiredButton>
                ),
              ]
            : []),
          auth?.user ? <UserConnectedDropdown key="user-dropdown" user={auth.user} /> : <UserSignInDropdown key="user-sign-in-dropdown" />,
        ]}
        brandTop={<BrandTop />}
        serviceTagline={t('header.description')}
        serviceTitle={
          <>
            {t('header.title')}
            <span className={'fr-ml-1w fr-badge fr-badge--success fr-badge--no-icon'}>Beta</span>
          </>
        }
        {...(!!withNavigation && { navigation: <HeaderNavigation /> })}
        className="fr-header"
      />
      <Banner />
    </div>
  )
}
