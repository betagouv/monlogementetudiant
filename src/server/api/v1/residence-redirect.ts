import { env } from '~/server/env'
import { getAccommodationPath } from '~/utils/get-accommodation-url'

/**
 * Pour les consommateurs dotés d'une campagne de suivi (ex. Info Jeunes), les liens de candidature de
 * l'API (`externalUrl`, `ownerUrl`, `owner.url`) pointent vers la fiche résidence de Mon Logement
 * Étudiant plutôt que vers le site du gestionnaire. L'étudiant y retrouve le bouton vers le gestionnaire,
 * et Matomo attribue la visite (puis le clic « Consulter l'offre ») à la campagne.
 *
 * Seuls les liens renseignés sont réécrits : une résidence sans lien de candidature n'en gagne pas un,
 * l'affichage côté partenaire reste le même.
 */

export const buildResidencePageUrl = (accommodation: { city: string; slug: string }, campaign: string) => {
  const url = new URL(getAccommodationPath(accommodation.city, accommodation.slug), env.BASE_URL)
  url.searchParams.set('mtm_campaign', campaign)
  url.searchParams.set('mtm_medium', 'api')
  return url.toString()
}

type TApplyLinks = {
  city: string
  slug: string
  externalUrl?: string | null
  ownerUrl: string | null
  owner?: { url: string } | null
}

export const redirectApplyLinksToResidencePage = <T extends TApplyLinks>(accommodation: T, campaign: string | null): T => {
  if (!campaign) return accommodation
  const pageUrl = buildResidencePageUrl(accommodation, campaign)
  return {
    ...accommodation,
    externalUrl: accommodation.externalUrl ? pageUrl : accommodation.externalUrl,
    ownerUrl: accommodation.ownerUrl ? pageUrl : accommodation.ownerUrl,
    ...(accommodation.owner ? { owner: { ...accommodation.owner, url: accommodation.owner.url ? pageUrl : accommodation.owner.url } } : {}),
  }
}
