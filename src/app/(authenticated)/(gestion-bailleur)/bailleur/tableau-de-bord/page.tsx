import Badge from '@codegouvfr/react-dsfr/Badge'
import Breadcrumb from '@codegouvfr/react-dsfr/Breadcrumb'
import { DataVisualization } from '@codegouvfr/react-dsfr/picto'
import clsx from 'clsx'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { CalendlyLink } from '~/components/bailleur/calendly-link'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import avatarCecilia from '~/images/avatar-cecilia.svg'
import avatarYasmine from '~/images/avatar-yasmine.svg'
import { ANNUAL_UPDATE_YEAR } from '~/server/annual-update/service'
import { env } from '~/server/env'
import { PLACEMENT_SURVEY_SCHOOL_YEAR } from '~/server/placement-survey/service'
import { formatDay } from '~/utils/formatDate'
import { buildHref } from '~/utils/preserve-query-params'
import { DashboardTabs } from './dashboard-tabs'
import { getBailleurDashboardPageContext } from './get-bailleur-dashboard-page-context'
import { IncompleteResidencesAlert } from './incomplete-residences-alert'
import styles from './tableau-de-bord.module.css'

type TableauDeBordPageProps = {
  searchParams: Promise<{ page?: string; ownerId?: string }>
}

export default async function TableauDeBordPage({ searchParams }: TableauDeBordPageProps) {
  const calendlyUrl = z.string().parse(env.NEXT_PUBLIC_CALENDLY_URL)
  const awaitedSearchParams = await searchParams
  const t = await getTranslations('bailleur')
  const {
    session,
    accommodations,
    lastAvailabilityUpdate,
    incompleteAccommodations,
    scholarshipSurveyPending,
    placementSurveyPending,
    placementSurveyEndDate,
    annualUpdate,
    ctx,
  } = await getBailleurDashboardPageContext(awaitedSearchParams)

  if (!session || !session.user) {
    return notFound()
  }

  return (
    <div className="fr-container fr-pb-12w">
      <Breadcrumb
        currentPageLabel={<>{t('dashboard.breadcrumb.title', { name: session.user.name ?? '' })}</>}
        segments={[]}
        className="fr-mt-0 fr-pt-2w"
        classes={{ root: 'fr-mt-0 fr-mb-2w fr-pt-4w' }}
      />
      <div className="fr-flex fr-align-items-center fr-flex-gap-4v fr-my-4w fr-mt-md-0 fr-mb-md-4w">
        <DataVisualization width={62} height={66} />
        <h1 className="fr-mb-0">{t('dashboard.welcome.title', { firstname: session.user.firstname })}</h1>
      </div>
      <IncompleteResidencesAlert residences={incompleteAccommodations} ownerId={awaitedSearchParams.ownerId} />
      <div className="fr-flex fr-direction-column fr-direction-md-row fr-flex-gap-4v">
        <div
          className={clsx(
            'fr-col-md-6 fr-flex fr-direction-column fr-justify-content-space-between fr-align-items-center',
            styles.testimonialContainer,
          )}
        >
          <div
            className={clsx(
              'fr-flex fr-direction-column fr-align-items-center fr-justify-content-center fr-p-4w fr-p-md-6w',
              styles.testimonialContent,
            )}
          >
            <span className="fr-text--center fr-text--xl fr-mb-0">{t('dashboard.testimonial.quote')}</span>
            <div className="fr-flex fr-align-items-center fr-direction-md-row fr-direction-column fr-flex-gap-4v fr-mt-6w fr-position-relative">
              <Image src={avatarCecilia.src} alt={t('dashboard.testimonial.altText')} priority quality={100} width={56} height={56} />
              <Image
                className={styles.avatarYasmine}
                src={avatarYasmine.src}
                alt={t('dashboard.testimonial.yasmineAltText')}
                priority
                quality={100}
                width={56}
                height={56}
              />
              <div>
                <p className="fr-text--bold fr-mb-0">{t('dashboard.testimonial.author')}</p>
                <p className="fr-mb-0">{t('dashboard.testimonial.organization')}</p>
              </div>
            </div>
          </div>
          <div
            className={clsx(
              'fr-flex fr-direction-md-row fr-direction-column fr-justify-content-space-between fr-width-full',
              styles.testimonialDivider,
            )}
          >
            <div
              className={clsx(
                styles.ctaBorder,
                'fr-col-md-6 fr-p-2w fr-flex fr-direction-column fr-flex-gap-4v fr-align-items-center fr-justify-content-center',
              )}
            >
              <div className="fr-flex fr-flex-gap-4v">
                <span className="fr-hidden fr-unhidden-md ri-question-line" />
                <div className="fr-flex fr-direction-column fr-flex-gap-2v">
                  <span className="fr-text--bold">{t('dashboard.helpSection.faq.title')}</span>
                  <Link className="fr-link fr-align-self-start" href={buildHref('/bailleur/centre-d-aide', awaitedSearchParams)}>
                    {t('dashboard.helpSection.faq.link')}
                  </Link>
                </div>
              </div>
            </div>
            <div className="fr-col-md-6 fr-p-2w fr-flex fr-direction-column fr-flex-gap-4v fr-align-items-center fr-justify-content-center">
              <div className={styles.helpSectionItem}>
                <span className="fr-hidden fr-unhidden-md ri-discuss-line" />
                <div className="fr-flex fr-direction-column fr-flex-gap-2v">
                  <span className="fr-text--bold">{t('dashboard.helpSection.contact.title')}</span>
                  <CalendlyLink className="fr-link" href={calendlyUrl}>
                    {t('dashboard.helpSection.contact.link')}
                  </CalendlyLink>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className={clsx('fr-col-md-6', styles.priorityActionsContainer)}>
          <div>
            <span className="fr-h3 fr-text--bold">{t('dashboard.priorityActions.title')}</span>
            <div className={styles.actionsGrid}>
              {placementSurveyPending && (
                <div className={styles.actionCard}>
                  <div className={styles.actionHeader}>
                    <Link
                      className="fr-link fr-link--no-underline"
                      href={buildHref('/bailleur/enquete-logements-mle', awaitedSearchParams)}
                    >
                      <span className="fr-h6 fr-text-title--blue-france fr-mb-0">
                        {t('dashboard.priorityActions.actions.placementSurvey.title', { year: PLACEMENT_SURVEY_SCHOOL_YEAR })}
                      </span>
                    </Link>
                    <Badge severity="info" className="fr-hidden fr-unhidden-md" noIcon>
                      {t('dashboard.priorityActions.actions.placementSurvey.badge')}
                    </Badge>
                  </div>
                  <div className={styles.actionFooter}>
                    {placementSurveyEndDate && (
                      <span className={clsx('fr-text-mention--grey fr-text--sm fr-mb-0', styles.actionFooterText)}>
                        {t('dashboard.priorityActions.actions.placementSurvey.endDate', { date: placementSurveyEndDate })}
                      </span>
                    )}
                    <Link
                      className="fr-link fr-link--no-underline"
                      href={buildHref('/bailleur/enquete-logements-mle', awaitedSearchParams)}
                      aria-label={t('dashboard.priorityActions.actions.placementSurvey.title', { year: PLACEMENT_SURVEY_SCHOOL_YEAR })}
                    >
                      <span className="ri-arrow-right-line" />
                    </Link>
                  </div>
                </div>
              )}
              {annualUpdate && annualUpdate.rentsConfirmed < annualUpdate.total && (
                <div className={styles.actionCard}>
                  <div className={styles.actionHeader}>
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/mise-a-jour-annuelle', awaitedSearchParams)}>
                      <span className="fr-h6 fr-text-title--blue-france fr-mb-0">
                        {t('dashboard.priorityActions.actions.annualRents.title', { year: ANNUAL_UPDATE_YEAR })}
                      </span>
                    </Link>
                    <Badge severity="warning" className="fr-hidden fr-unhidden-md" noIcon>
                      {t('dashboard.priorityActions.actions.annualRents.badge')}
                    </Badge>
                  </div>
                  <div className={styles.actionFooter}>
                    <span className={clsx('fr-text-mention--grey fr-text--sm fr-mb-0', styles.actionFooterText)}>
                      {annualUpdate.deadline
                        ? t('dashboard.priorityActions.actions.annualRents.progressWithDeadline', {
                            confirmed: annualUpdate.rentsConfirmed,
                            total: annualUpdate.total,
                            date: annualUpdate.deadline,
                          })
                        : t('dashboard.priorityActions.actions.annualRents.progress', {
                            confirmed: annualUpdate.rentsConfirmed,
                            total: annualUpdate.total,
                          })}
                    </span>
                    <Link
                      className="fr-link fr-link--no-underline"
                      href={buildHref('/bailleur/mise-a-jour-annuelle', awaitedSearchParams)}
                      aria-label={t('dashboard.priorityActions.actions.annualRents.title', { year: ANNUAL_UPDATE_YEAR })}
                    >
                      <span className="ri-arrow-right-line" />
                    </Link>
                  </div>
                </div>
              )}
              {annualUpdate && annualUpdate.keyInfoIncomplete > 0 && (
                <div className={styles.actionCard}>
                  <div className={styles.actionHeader}>
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/mise-a-jour-annuelle', awaitedSearchParams)}>
                      <span className="fr-h6 fr-text-title--blue-france fr-mb-0">
                        {t('dashboard.priorityActions.actions.keyInfo.title', { year: ANNUAL_UPDATE_YEAR })}
                      </span>
                    </Link>
                    <Badge severity="warning" className="fr-hidden fr-unhidden-md" noIcon>
                      {t('dashboard.priorityActions.actions.keyInfo.badge')}
                    </Badge>
                  </div>
                  <div className={styles.actionFooter}>
                    <span className={clsx('fr-text-mention--grey fr-text--sm fr-mb-0', styles.actionFooterText)}>
                      {t('dashboard.priorityActions.actions.keyInfo.progress', {
                        incomplete: annualUpdate.keyInfoIncomplete,
                        total: annualUpdate.total,
                      })}
                    </span>
                    <Link
                      className="fr-link fr-link--no-underline"
                      href={buildHref('/bailleur/mise-a-jour-annuelle', awaitedSearchParams)}
                      aria-label={t('dashboard.priorityActions.actions.keyInfo.title', { year: ANNUAL_UPDATE_YEAR })}
                    >
                      <span className="ri-arrow-right-line" />
                    </Link>
                  </div>
                </div>
              )}
              {scholarshipSurveyPending && (
                <div className={styles.actionCard}>
                  <div className={styles.actionHeader}>
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/enquete-boursiers', awaitedSearchParams)}>
                      <span className="fr-h6 fr-text-title--blue-france fr-mb-0">
                        {t('dashboard.priorityActions.actions.scholarshipSurvey.title')}
                      </span>
                    </Link>
                    <Badge severity="new" className="fr-hidden fr-unhidden-md" noIcon>
                      {t('dashboard.priorityActions.actions.scholarshipSurvey.badge')}
                    </Badge>
                  </div>
                  <div className={styles.actionFooter}>
                    <Link
                      className="fr-link fr-link--no-underline"
                      href={buildHref('/bailleur/enquete-boursiers', awaitedSearchParams)}
                      aria-label={t('dashboard.priorityActions.actions.scholarshipSurvey.title')}
                    >
                      <span className="ri-arrow-right-line" />
                    </Link>
                  </div>
                </div>
              )}
              {ctx.owner.contactMode === EOwnerContactMode.NONE && ctx.isAdministrator && (
                <div className={styles.actionCard}>
                  <div className={styles.actionHeader}>
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/contacts', awaitedSearchParams)}>
                      <span className="fr-h6 fr-text-title--blue-france fr-mb-0">
                        {t('dashboard.priorityActions.actions.contactMode.title')}
                      </span>
                    </Link>
                    <Badge severity="new" className="fr-hidden fr-unhidden-md" noIcon>
                      {t('dashboard.priorityActions.actions.contactMode.badge')}
                    </Badge>
                  </div>
                  <div className={styles.actionFooter}>
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/contacts', awaitedSearchParams)}>
                      <span className="ri-arrow-right-line" />
                    </Link>
                  </div>
                </div>
              )}
              {ctx.owner.contactMode !== EOwnerContactMode.NONE && ctx.hasPermission('manage_applications') && (
                <div className={styles.actionCard}>
                  <div className={styles.actionHeader}>
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/contacts', awaitedSearchParams)}>
                      <span className="fr-h6 fr-text-title--blue-france fr-mb-0">
                        {t('dashboard.priorityActions.actions.contactsModeration.title')}
                      </span>
                    </Link>
                    <Badge severity="new" className="fr-hidden fr-unhidden-md" noIcon>
                      {t('dashboard.priorityActions.actions.contactsModeration.badge')}
                    </Badge>
                  </div>
                  <div className={styles.actionFooter}>
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/contacts', awaitedSearchParams)}>
                      <span className="ri-arrow-right-line" />
                    </Link>
                  </div>
                </div>
              )}
              {/* Sans manage_residences, la section renvoie ici : la carte serait un lien mort. */}
              {ctx.hasPermission('manage_residences') && (
                <div className={styles.actionCard}>
                  <div className={styles.actionHeader}>
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/residences', awaitedSearchParams)}>
                      <span className="fr-h6 fr-text-title--blue-france fr-mb-0">
                        {t('dashboard.priorityActions.actions.availability.title')}
                      </span>
                    </Link>
                    <Badge severity="success" className="fr-hidden fr-unhidden-md" noIcon>
                      {t('dashboard.priorityActions.actions.availability.badge')}
                    </Badge>
                  </div>
                  <div className={styles.actionFooter}>
                    {lastAvailabilityUpdate && (
                      <span className={clsx('fr-text-mention--grey fr-text--sm fr-mb-0', styles.actionFooterText)}>
                        {t('dashboard.priorityActions.actions.availability.lastUpdate', { date: formatDay(lastAvailabilityUpdate) })}
                      </span>
                    )}
                    <Link className="fr-link fr-link--no-underline" href={buildHref('/bailleur/residences', awaitedSearchParams)}>
                      <span className="ri-arrow-right-line" />
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className={styles.tabsWrapper}>
        <DashboardTabs
          accommodations={accommodations}
          page={Number(awaitedSearchParams.page) || 1}
          ownerId={awaitedSearchParams.ownerId}
          canManageResidences={ctx.hasPermission('manage_residences')}
        />
      </div>
    </div>
  )
}
