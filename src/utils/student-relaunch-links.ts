export const ALERT_CITY_SEARCH_PARAM = 'ville'

const SEARCH_PATH = '/trouver-un-logement-etudiant'
const ALERTS_PATH = '/mon-espace/alertes'

export const buildStudentRelaunchLinks = (baseUrl: string, citySlug: string | null | undefined) => {
  if (!citySlug) return { searchUrl: `${baseUrl}${SEARCH_PATH}`, alertUrl: `${baseUrl}${ALERTS_PATH}` }
  const slug = encodeURIComponent(citySlug)
  return {
    searchUrl: `${baseUrl}${SEARCH_PATH}/ville/${slug}`,
    alertUrl: `${baseUrl}${ALERTS_PATH}?${ALERT_CITY_SEARCH_PARAM}=${slug}`,
  }
}
