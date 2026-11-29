'use client'

import { Button } from '@codegouvfr/react-dsfr/Button'
import { Input } from '@codegouvfr/react-dsfr/Input'
import { Select } from '@codegouvfr/react-dsfr/Select'
import clsx from 'clsx'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useEffect, useRef } from 'react'
import { NewWindowHint } from '~/components/ui/new-window'
import { RentSearchModal } from '~/components/ui/rent-search-modal'
import { CVEC_AMOUNT, EXPENSE_RANGES, ExpenseType, useBudgetSimulator, YEARLY_ONLY_EXPENSE_TYPES } from './budget-simulator-context'
import styles from './forms.module.css'

export function ExpenseForm() {
  const { state, updateMonthlyExpenses, updateExpenseFrequencies, addExpenseType, removeExpenseType, replaceExpenseType } =
    useBudgetSimulator()
  const t = useTranslations('budgetSimulator.expenses')

  const handleExpenseChange = (type: ExpenseType, value: number) => {
    updateMonthlyExpenses({ [type]: value })
  }

  const expenseTypes = [
    'housing',
    'housingCharges',
    'food',
    'dailyLife',
    'communication',
    'transport',
    'registrationFees',
    'cvec',
    'studyMaterials',
    'mutuelle',
    'otherHealthcare',
    'enjoyment',
    'childcare',
    'other',
    'securityDeposit',
    'agencyFees',
    'apartmentEquipment',
  ] as ExpenseType[]

  const rowsRef = useRef<HTMLDivElement>(null)
  const shouldFocusNewRow = useRef(false)

  const handleAddExpenseType = () => {
    const unusedType = expenseTypes.find((type) => !state.activeExpenseTypes.includes(type))
    if (unusedType) {
      shouldFocusNewRow.current = true
      addExpenseType(unusedType)
    }
  }

  // RGAA 12.8 : après l'ajout d'une ligne, le focus est placé sur son premier champ.
  const rowsCount = state.activeExpenseTypes.length
  useEffect(() => {
    if (!shouldFocusNewRow.current || rowsCount === 0) return
    shouldFocusNewRow.current = false
    rowsRef.current?.querySelector<HTMLSelectElement>('fieldset:last-of-type select')?.focus()
  }, [rowsCount])

  const handleRemoveExpenseType = (type: ExpenseType) => removeExpenseType(type)

  const canAddMore = state.activeExpenseTypes.length < expenseTypes.length

  return (
    <div ref={rowsRef} className="fr-flex fr-direction-column fr-flex-gap-4v">
      {state.activeExpenseTypes.map((type, index) => {
        const yearlyOnly = YEARLY_ONLY_EXPENSE_TYPES.includes(type as (typeof YEARLY_ONLY_EXPENSE_TYPES)[number])

        return (
          <fieldset key={index} className={clsx('fr-flex fr-flex-gap-4v', styles.formRow, styles.rowFieldset)}>
            <legend className="fr-sr-only">{t('expenseRowLegend', { category: t(`types.${type}`) })}</legend>
            <div className={clsx('fr-flex-basis-0 fr-flex-grow-1', styles.sourceSelect)}>
              <Select
                className={styles.select}
                label={t('categoryLabel')}
                nativeSelectProps={{
                  value: type,
                  onChange: (e) => replaceExpenseType(type, e.target.value as ExpenseType),
                }}
              >
                {expenseTypes
                  .filter((expenseType) => expenseType === type || !state.activeExpenseTypes.includes(expenseType))
                  .map((expenseType) => (
                    <option key={expenseType} value={expenseType}>
                      {t(`types.${expenseType}`)}
                    </option>
                  ))}
              </Select>
            </div>
            <div className={clsx('fr-flex-basis-0 fr-flex-grow-1', styles.frequencySelect)}>
              <Select
                label={t('frequencyLabel')}
                nativeSelectProps={{
                  value: state.expenseFrequencies[type],
                  onChange: (e) => updateExpenseFrequencies({ [type]: e.target.value as 'monthly' | 'yearly' }),
                }}
              >
                {!yearlyOnly && <option value="monthly">{t('frequencies.monthly')}</option>}
                <option value="yearly">{t('frequencies.yearly')}</option>
              </Select>
            </div>
            <div className={clsx('fr-flex-basis-0 fr-flex-grow-1', styles.amountInput)}>
              <div className="fr-flex fr-direction-column">
                <Input
                  className="fr-mb-1w"
                  label={t('amountLabel')}
                  nativeInputProps={{
                    type: 'number',
                    min: 0,
                    value: state.monthlyExpenses[type] === 0 ? '' : state.monthlyExpenses[type],
                    onChange: (e) => handleExpenseChange(type, Number(e.target.value) || 0),
                  }}
                  iconId="ri-money-euro-circle-line"
                />

                {EXPENSE_RANGES[type as keyof typeof EXPENSE_RANGES] && (
                  <span className="fr-text--xs fr-mb-0">
                    {t('amountHint', {
                      low: EXPENSE_RANGES[type as keyof typeof EXPENSE_RANGES].lowRange,
                      high: EXPENSE_RANGES[type as keyof typeof EXPENSE_RANGES].highRange,
                    })}
                  </span>
                )}
                {type === 'cvec' && <span className="fr-text--xs fr-mb-0">{t('cvecHint', { amount: CVEC_AMOUNT })}</span>}
                {type === 'housing' && (
                  <RentSearchModal
                    onApply={(selectedCity) => {
                      handleExpenseChange('housing', Math.round(selectedCity.rentFor20M2))
                    }}
                  />
                )}
              </div>
            </div>
            <div
              className={clsx(
                'fr-flex fr-flex-gap-2v',
                type === 'housing'
                  ? 'fr-align-items-center fr-mb-1w'
                  : EXPENSE_RANGES[type as keyof typeof EXPENSE_RANGES]
                    ? 'fr-align-items-center fr-mt-1w'
                    : 'fr-align-items-end fr-mb-1w',
              )}
            >
              {state.activeExpenseTypes.length > 1 && (
                <Button
                  priority="tertiary"
                  title={`${t('removeExpenseTitle')} : ${t(`types.${type}`)}`}
                  iconId="ri-delete-bin-line"
                  size="small"
                  onClick={() => handleRemoveExpenseType(type)}
                />
              )}
            </div>
          </fieldset>
        )
      })}
      {canAddMore && (
        <Button iconId="ri-add-line" priority="secondary" size="small" onClick={handleAddExpenseType}>
          {t('addExpenseLabel')}
        </Button>
      )}
      {state.activeExpenseTypes.some((type) => EXPENSE_RANGES[type as keyof typeof EXPENSE_RANGES]) && (
        <div>
          <hr className="fr-pt-2w fr-pb-0 fr-mt-2w" />
          <p className="fr-text--xs fr-mb-0 fr-text-mention--grey">
            {t.rich('rangesSource', {
              link: (chunks) => (
                <Link
                  className="fr-link fr-text--xs"
                  href="https://www.ove-national.education.fr/wp-content/uploads/2024/03/OVE-BROCHURE-REPERES-CDV2023-1-1.pdf"
                  target="_blank"
                >
                  {chunks}
                  <NewWindowHint />
                </Link>
              ),
            })}
          </p>
        </div>
      )}
    </div>
  )
}
