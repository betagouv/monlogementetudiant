'use client'

import Accordion from '@codegouvfr/react-dsfr/Accordion'
import { useTranslations } from 'next-intl'
import { type HelpSimulatorFormData } from '~/components/helps-simulator/help-simulator-schema'

const STATUS_KEYS = {
  student: 'student',
  apprentice: 'apprentice',
  'employed-student': 'employedStudent',
  lyceen: 'lyceen',
  'boursier-crous': 'boursierCrous',
} as const

const SCHOLARSHIP_KEYS = {
  'bourse-lycee': 'bourseLycee',
  'bourse-crous': 'bourseCrous',
  'allocation-speciale': 'allocationSpeciale',
  non: 'none',
} as const

const formatAmount = (amount: number) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(amount)

export const SimulationAnswersRecap = ({ inputs }: { inputs: HelpSimulatorFormData }) => {
  const t = useTranslations('student.housingAid.recap')
  const tStatuses = useTranslations('simulator.form.situation.statuses')
  const tAnswers = useTranslations('simulator.form.answers')

  const hasRent = typeof inputs.monthlyRent === 'number' && !Number.isNaN(inputs.monthlyRent)

  const rows: { label: string; value: string }[] = [
    { label: t('city'), value: inputs.city },
    { label: t('age'), value: t('ageValue', { age: inputs.age }) },
    { label: t('status'), value: inputs.status.map((status) => tStatuses(STATUS_KEYS[status])).join(', ') },
    ...(inputs.scholarship ? [{ label: t('scholarship'), value: t(`scholarships.${SCHOLARSHIP_KEYS[inputs.scholarship]}`) }] : []),
    { label: t('monthlyIncome'), value: formatAmount(inputs.monthlyIncome) },
    { label: t('monthlyRent'), value: hasRent ? formatAmount(inputs.monthlyRent as number) : t('rentUnknown') },
    { label: t('guarantor'), value: tAnswers(inputs.hasGuarantor) },
    ...(inputs.changingRegion ? [{ label: t('changingRegion'), value: tAnswers(inputs.changingRegion) }] : []),
    ...(inputs.isInternationalStudent ? [{ label: t('internationalStudent'), value: tAnswers('yes') }] : []),
  ]

  return (
    <Accordion label={t('title')} className="fr-mb-4w">
      <dl className="fr-mb-0">
        {rows.map(({ label, value }) => (
          <div key={label} className="fr-grid-row fr-py-1w fr-border-bottom">
            <dt className="fr-col-12 fr-col-md-5 fr-text--bold fr-text--sm fr-mb-0">{label}</dt>
            <dd className="fr-col-12 fr-col-md-7 fr-text--sm fr-mb-0 fr-ml-0">{value}</dd>
          </div>
        ))}
      </dl>
    </Accordion>
  )
}
