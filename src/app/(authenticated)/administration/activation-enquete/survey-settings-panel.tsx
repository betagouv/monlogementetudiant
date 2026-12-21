'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Input from '@codegouvfr/react-dsfr/Input'
import ToggleSwitch from '@codegouvfr/react-dsfr/ToggleSwitch'
import { useAdminSurveySettings, useUpdateAdminSurveySetting } from '~/hooks/use-admin-survey-settings'
import type { TSurveyKey } from '~/server/db/schema/survey-settings'

const SURVEYS: { key: TSurveyKey; title: string; description: string; endDateLabel?: string }[] = [
  {
    key: 'annual_update',
    title: 'Mise à jour annuelle 2027 (loyers et infos clés)',
    description:
      'Affiche les actions prioritaires « loyers » et « infos clés », la page de mise à jour annuelle et l’alerte sur chaque fiche résidence. L’activation fige un relevé de complétude.',
    endDateLabel: 'Date limite affichée aux gestionnaires',
  },
  {
    key: 'placement',
    title: 'Enquête flash : logements obtenus grâce à MLE',
    description: 'Combien d’étudiants venus de Mon Logement Étudiant ont obtenu un logement dans chaque résidence.',
    endDateLabel: 'Date de fin affichée aux gestionnaires',
  },
  {
    key: 'scholarship',
    title: 'Enquête flash : part d’étudiants boursiers',
    description: 'Part d’étudiants boursiers logés dans chaque résidence.',
  },
]

export const SurveySettingsPanel = () => {
  const { data: settings, isLoading } = useAdminSurveySettings()
  const { mutate, isPending, isError } = useUpdateAdminSurveySetting()

  return (
    <div>
      <h1 className="fr-h3">Activation des enquêtes et campagnes</h1>
      <p>
        Une enquête ou une campagne activée apparaît dans le menu, le tableau de bord et à la connexion des gestionnaires ayant la
        permission de gérer les résidences.
      </p>
      {isError && <Alert className="fr-mb-3w" severity="error" small description="La mise à jour a échoué, veuillez réessayer." />}
      {SURVEYS.map((survey) => {
        const setting = settings?.find((s) => s.survey === survey.key)
        return (
          <section key={survey.key} className="fr-p-3w fr-mb-3w fr-background-alt--grey">
            <h2 className="fr-h5 fr-mb-1w">{survey.title}</h2>
            <p className="fr-text--sm fr-text-mention--grey">{survey.description}</p>
            <ToggleSwitch
              label="Visible par les gestionnaires"
              checked={setting?.enabled ?? false}
              disabled={isLoading || isPending}
              onChange={(enabled) => mutate({ survey: survey.key, enabled })}
              showCheckedHint
              inputTitle={`Activer ${survey.title}`}
            />
            {survey.endDateLabel && (
              <Input
                className="fr-mt-2w fr-mb-0"
                label={survey.endDateLabel}
                hintText="Information seulement : tout reste ouvert tant que l’interrupteur est activé."
                disabled={isLoading || isPending}
                nativeInputProps={{
                  type: 'date',
                  key: setting?.endDate ?? 'empty',
                  defaultValue: setting?.endDate ?? '',
                  onBlur: (e) => {
                    const endDate = e.target.value || null
                    if (endDate !== (setting?.endDate ?? null)) mutate({ survey: survey.key, endDate })
                  },
                }}
              />
            )}
          </section>
        )
      })}
    </div>
  )
}
