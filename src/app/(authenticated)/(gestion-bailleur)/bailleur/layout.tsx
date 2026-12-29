import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { AnnualUpdateLoginModal } from '~/components/bailleur/annual-update/annual-update-login-modal'
import { ContactModePromoBanner } from '~/components/bailleur/contact-mode-promo-banner'
import { PlacementSurveyLoginModal } from '~/components/bailleur/placement-survey/placement-survey-login-modal'
import { ScholarshipSurveyLoginModal } from '~/components/bailleur/scholarship-survey/scholarship-survey-login-modal'
import { ImpersonationBanner } from '~/components/impersonation/impersonation-banner'
import { CommonFooter } from '~/components/ui/footer/footer'
import { WorkspaceHeaderComponent } from '~/components/ui/header/workspace-header'
import { canAccessOwnerSpace } from '~/lib/roles'
import { ANNUAL_UPDATE_YEAR, isAnnualUpdatePendingForUser } from '~/server/annual-update/service'
import { getAccommodationScope } from '~/server/bailleur/accommodation-scope'
import { hasPermission } from '~/server/bailleur/permissions'
import { isPlacementSurveyPendingForUser, PLACEMENT_SURVEY_SCHOOL_YEAR } from '~/server/placement-survey/service'
import { SCHOLARSHIP_SURVEY_SCHOOL_YEAR } from '~/server/scholarship-survey/active'
import { isSurveyPendingForUser } from '~/server/scholarship-survey/service'
import { getServerSession } from '~/services/better-auth'
import { safeCallbackPath } from '~/utils/safe-callback-path'
import styles from './layout.module.css'

export const generateMetadata = async () => {
  const t = await getTranslations('metadata')
  return {
    description: t('workspace.description'),
    title: t('workspace.title'),
    robots: {
      index: false,
      follow: false,
    },
  }
}

export default async function WorkspaceLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const session = await getServerSession()

  // Une session absente n'est pas une page introuvable : c'est le cas d'un lien de connexion périmé
  // ou d'une session expirée, on renvoie l'utilisateur au formulaire de connexion, puis à la page demandée.
  if (!session) {
    const callbackPath = safeCallbackPath((await headers()).get('x-pathname'), '/bailleur/')
    redirect(callbackPath ? `/gestionnaire/se-connecter?callbackUrl=${encodeURIComponent(callbackPath)}` : '/gestionnaire/se-connecter')
  }

  // Un étudiant authentifié (ou un rôle inattendu), en revanche, n'a pas à découvrir l'existence de
  // l'espace gestionnaire.
  if (!canAccessOwnerSpace(session.user.role)) {
    return notFound()
  }

  const isBailleurUser = session.user.role !== 'admin' && !!session.user.bailleurRole
  const surveyOwnerId = session.user.owner?.id
  const canAnswerSurveys =
    isBailleurUser &&
    !!surveyOwnerId &&
    hasPermission(
      {
        role: session.user.role,
        bailleurRole: session.user.bailleurRole ?? null,
        bailleurPermissions: session.user.bailleurPermissions ?? [],
      },
      'manage_residences',
    )
  const surveyScope = canAnswerSurveys ? await getAccommodationScope(session.user.id) : null
  const showPlacementSurveyModal = !!surveyOwnerId && !!surveyScope && (await isPlacementSurveyPendingForUser(surveyOwnerId, surveyScope))
  const showScholarshipSurveyModal =
    !showPlacementSurveyModal && !!surveyOwnerId && !!surveyScope && (await isSurveyPendingForUser(surveyOwnerId, surveyScope))
  const showAnnualUpdateModal =
    !showPlacementSurveyModal &&
    !showScholarshipSurveyModal &&
    !!surveyOwnerId &&
    !!surveyScope &&
    (await isAnnualUpdatePendingForUser(surveyOwnerId, surveyScope))

  return (
    <>
      <WorkspaceHeaderComponent />
      <ImpersonationBanner />
      <ContactModePromoBanner />
      <main className={styles.container}>{children}</main>
      {showPlacementSurveyModal && <PlacementSurveyLoginModal schoolYear={PLACEMENT_SURVEY_SCHOOL_YEAR} />}
      {showScholarshipSurveyModal && <ScholarshipSurveyLoginModal schoolYear={SCHOLARSHIP_SURVEY_SCHOOL_YEAR} />}
      {showAnnualUpdateModal && <AnnualUpdateLoginModal year={ANNUAL_UPDATE_YEAR} />}
      <CommonFooter />
    </>
  )
}
