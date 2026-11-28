import { HeaderQuickAccessItem } from '@codegouvfr/react-dsfr/Header'
import { cookies } from 'next/headers'
import { useTranslations } from 'next-intl'
import { FC } from 'react'

import { LanguageLink } from '~/components/ui/header/langage-selection/language-link'
import { AvailableLocales, resolveLocale, SERVED_LOCALES } from '~/i18n/locales'

export const LanguageSelect: FC = async () => {
  const cookieStore = await cookies()
  const lang = resolveLocale(cookieStore.get('NEXT_LOCALE')?.value)
  const availablesLocales = SERVED_LOCALES
  const t = useTranslations('languages')

  const fullNameByLang = {
    [AvailableLocales.FR]: t('fr'),
    [AvailableLocales.EN]: t('en'),
  }

  return (
    <HeaderQuickAccessItem
      id="language-select"
      className="language-select"
      quickAccessItem={{
        buttonProps: {
          'aria-controls': 'language-select-menu',
          'aria-expanded': false,
          className: 'fr-btn--tertiary fr-translate fr-nav',
          title: t('title'),
        },
        iconId: 'fr-icon-translate-2',
        text: (
          <>
            <div>
              <span className="short-label">{lang.toUpperCase()}</span>
              <span className="fr-hidden-lg"> -{fullNameByLang[lang as AvailableLocales]}</span>{' '}
            </div>
            <div className="fr-collapse fr-menu" id="language-select-menu">
              <ul className="fr-menu__list">
                {availablesLocales.map((lang_i) => (
                  <li key={lang_i}>
                    <LanguageLink activeLocale={lang} locale={lang_i} fullNameByLang={fullNameByLang[lang_i as AvailableLocales]} />
                  </li>
                ))}
              </ul>
            </div>
          </>
        ),
      }}
    />
  )
}
