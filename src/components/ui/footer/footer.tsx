import clsx from 'clsx'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { expandBbox } from '~/components/map/map-utils'
import { BrandTop } from '~/components/ui/brand-top'
import { getPopularCities } from '~/server/territories/get-popular-cities'
import styles from './footer.module.css'

const ITEMS_PER_COLUMN = 8
const GOVERNMENT_DOMAINS = ['info.gouv.fr', 'service-public.gouv.fr', 'legifrance.gouv.fr', 'data.gouv.fr']
const ETALAB_LICENSE_URL = 'https://github.com/etalab/licence-ouverte/blob/master/LO.md'

type FooterLink = { text: string; href: string; external?: boolean }

/**
 * Footer DSFR, balisage repris de `@codegouvfr/react-dsfr/Footer` (v1.32). Il est écrit ici pour que
 * chaque lien ouvrant une nouvelle fenêtre porte un aria-label reprenant son intitulé visible
 * (RGAA 6.1 : sur un lien, l'intitulé prévaut sur l'attribut title, que le DSFR utilisait).
 */
export const CommonFooter = async () => {
  const t = await getTranslations()
  const popularCities = await getPopularCities()
  const cityLinks = popularCities
    .sort((a, b) => b.nbTotalApartments - a.nbTotalApartments)
    .map((city) => {
      const { west, south, east, north } = expandBbox(city.bbox.xmin, city.bbox.ymin, city.bbox.xmax, city.bbox.ymax)
      return {
        id: city.id,
        text: t('footer.cityLink', { city: city.name }),
        href: `/trouver-un-logement-etudiant/ville/${city.slug}?vue=carte&bbox=${west},${south},${east},${north}`,
      }
    })
  const columns = [0, 1, 2, 3].map((i) =>
    i < 3 ? cityLinks.slice(i * ITEMS_PER_COLUMN, (i + 1) * ITEMS_PER_COLUMN) : cityLinks.slice(i * ITEMS_PER_COLUMN),
  )

  const newWindowProps = (label: string) =>
    ({ target: '_blank', rel: 'noopener noreferrer', 'aria-label': t('accessibility.linkNewWindow', { label }) }) as const

  const bottomLinks: FooterLink[] = [
    { text: t('footer.websiteMap'), href: '/plan-du-site' },
    { text: t('footer.accessibilityStatus'), href: '/accessibilite' },
    { text: t('footer.legalNotice'), href: 'https://info.monlogementetudiant.beta.gouv.fr/mentions-legales/', external: true },
    { text: t('footer.bottom.privacy'), href: '/politique-de-confidentialite' },
    { text: t('footer.bottom.budget'), href: '/budget' },
    {
      text: t('footer.bottom.communicationKit'),
      href: 'https://info.monlogementetudiant.beta.gouv.fr/kit-de-communication/',
      external: true,
    },
    {
      text: t('footer.bottom.terms'),
      href: 'https://info.monlogementetudiant.beta.gouv.fr/conditions-generales-dutilisation/',
      external: true,
    },
  ]

  return (
    <footer id="fr-footer" className={clsx('fr-footer', styles.footer)} role="contentinfo">
      <div className="fr-footer__top">
        <div className="fr-container">
          <span className="fr-text--bold fr-text--xs fr-m-0" style={{ paddingBottom: '12px', display: 'inline-block', fontSize: '12px' }}>
            {t('footer.linkList.citiesCategoryName')}
          </span>
          <div className="fr-grid-row fr-grid-row--gutters">
            {columns.map(
              (links, columnIndex) =>
                links.length > 0 && (
                  <div key={columnIndex} className="fr-col-12 fr-col-sm-3 fr-col-md-2">
                    <ul className="fr-footer__top-list">
                      {links.map((link) => (
                        <li key={link.id}>
                          <Link href={link.href} className="fr-footer__top-link">
                            {link.text}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
            )}
          </div>
        </div>
      </div>
      <div className="fr-container">
        <div className="fr-footer__body">
          <div className="fr-footer__brand fr-enlarge-link">
            <Link href="/" title={t('metadata.home.title')}>
              <p className={clsx('fr-logo', styles.logo)}>
                <BrandTop />
              </p>
            </Link>
          </div>
          <div className="fr-footer__content">
            <p className="fr-footer__content-desc">
              <span style={{ fontWeight: 'bold' }}>{t('footer.brand')}</span>
              <br />
              {t('header.description')}
            </p>
            <ul className="fr-footer__content-list">
              {GOVERNMENT_DOMAINS.map((domain) => (
                <li key={domain} className="fr-footer__content-item">
                  <a className="fr-footer__content-link" href={`https://${domain}`} {...newWindowProps(domain)}>
                    {domain}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="fr-footer__bottom">
          <ul className="fr-footer__bottom-list">
            {bottomLinks.map((link) => (
              <li key={link.href} className="fr-footer__bottom-item">
                {link.external ? (
                  <a className="fr-footer__bottom-link" href={link.href} {...newWindowProps(link.text)}>
                    {link.text}
                  </a>
                ) : (
                  <Link className="fr-footer__bottom-link" href={link.href}>
                    {link.text}
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <div className="fr-footer__bottom-copy">
            <p>
              {t.rich('footer.license', {
                link: (chunks) => (
                  <a href={ETALAB_LICENSE_URL} {...newWindowProps(t('footer.licenseName'))}>
                    {chunks}
                  </a>
                ),
              })}
            </p>
          </div>
        </div>
      </div>
    </footer>
  )
}
