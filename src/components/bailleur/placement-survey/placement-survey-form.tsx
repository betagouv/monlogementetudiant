'use client'

import Badge from '@codegouvfr/react-dsfr/Badge'
import Button from '@codegouvfr/react-dsfr/Button'
import Checkbox from '@codegouvfr/react-dsfr/Checkbox'
import Input from '@codegouvfr/react-dsfr/Input'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createToast } from '~/components/ui/createToast'
import {
  createZPlacementSurveyAnswer,
  createZPlacementSurveyOwnerAnswer,
  EMPTY_PLACEMENT_OWNER_ANSWER,
  getChangedPlacementAnswers,
  isPlacementAnswerFilled,
  isPlacementOwnerAnswerChanged,
  type TPlacementSurveyAnswer,
  type TPlacementSurveyOwnerAnswer,
} from '~/schemas/placement-survey'
import { useTRPC, useTRPCClient } from '~/server/trpc/client'
import { buildHref } from '~/utils/preserve-query-params'
import styles from './placement-survey-form.module.css'
import { PlacementSurveyMissingModal, placementSurveyMissingModal } from './placement-survey-missing-modal'

type RowDraft = { accommodationId: number; name: string; capacity: number | null; allocated: string; mle: string; notTracked: boolean }
type OwnerDraft = { allocated: string; mle: string; rate: string; sourceUnknown: boolean; comment: string }
type FieldErrors = Record<string, string>

const AUTOSAVE_DELAY_MS = 800

const toNumber = (value: string): number | null => (value.trim() === '' ? null : Number(value))
const toText = (value: number | null): string => value?.toString() ?? ''

const toAnswer = (row: RowDraft): TPlacementSurveyAnswer => ({
  accommodationId: row.accommodationId,
  allocatedCount: row.notTracked ? null : toNumber(row.allocated),
  mleCount: row.notTracked ? null : toNumber(row.mle),
  notTracked: row.notTracked,
})

const toOwnerAnswer = (owner: OwnerDraft): TPlacementSurveyOwnerAnswer => ({
  globalAllocatedCount: toNumber(owner.allocated),
  globalMleCount: toNumber(owner.mle),
  globalMleRate: toNumber(owner.rate),
  sourceUnknown: owner.sourceUnknown,
  comment: owner.comment.trim() === '' ? null : owner.comment,
})

const issuesByField = (issues: { path: PropertyKey[]; message: string }[]): FieldErrors =>
  Object.fromEntries(issues.map((issue) => [String(issue.path[0]), issue.message]))

const numberInputProps = (value: string, onChange: (value: string) => void, max?: number) => ({
  type: 'number' as const,
  inputMode: 'numeric' as const,
  min: 0,
  max,
  step: 1,
  value,
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value),
})

export function PlacementSurveyForm({ ownerId, schoolYear }: { ownerId?: number; schoolYear: string }) {
  const t = useTranslations('bailleur.placementSurvey')
  const tSchemas = useTranslations('schemas')
  const answerSchema = useMemo(() => createZPlacementSurveyAnswer(tSchemas), [tSchemas])
  const ownerSchema = useMemo(() => createZPlacementSurveyOwnerAnswer(tSchemas), [tSchemas])
  const trpc = useTRPC()
  const trpcClient = useTRPCClient()
  const queryClient = useQueryClient()
  const router = useRouter()
  const searchParams = useSearchParams()
  const dashboardHref = buildHref('/bailleur/tableau-de-bord', searchParams)

  const { data } = useQuery(trpc.placementSurvey.getForm.queryOptions({ ownerId }))
  const [rows, setRows] = useState<RowDraft[] | null>(null)
  const [owner, setOwner] = useState<OwnerDraft | null>(null)
  const [missing, setMissing] = useState<{ id: number; name: string }[]>([])
  const savedRowsRef = useRef(new Map<number, TPlacementSurveyAnswer | null>())
  const savedOwnerRef = useRef<TPlacementSurveyOwnerAnswer>(EMPTY_PLACEMENT_OWNER_ANSWER)
  const rowsRef = useRef<RowDraft[] | null>(null)
  const ownerRef = useRef<OwnerDraft | null>(null)
  rowsRef.current = rows
  ownerRef.current = owner

  useEffect(() => {
    if (!data || rows) return
    savedRowsRef.current = new Map(data.residences.map((r) => [r.id, r.answer]))
    savedOwnerRef.current = data.owner
    setRows(
      data.residences.map((r) => ({
        accommodationId: r.id,
        name: r.name,
        capacity: r.capacity,
        allocated: toText(r.answer?.allocatedCount ?? null),
        mle: toText(r.answer?.mleCount ?? null),
        notTracked: r.answer?.notTracked ?? false,
      })),
    )
    setOwner({
      allocated: toText(data.owner.globalAllocatedCount),
      mle: toText(data.owner.globalMleCount),
      rate: toText(data.owner.globalMleRate),
      sourceUnknown: data.owner.sourceUnknown,
      comment: data.owner.comment ?? '',
    })
  }, [data, rows])

  const rowErrors = useMemo(() => {
    const byRow = new Map<number, FieldErrors>()
    for (const row of rows ?? []) {
      const result = answerSchema.safeParse(toAnswer(row))
      if (!result.success) byRow.set(row.accommodationId, issuesByField(result.error.issues))
    }
    return byRow
  }, [rows, answerSchema])

  const ownerErrors = useMemo(() => {
    if (!owner) return {}
    const result = ownerSchema.safeParse(toOwnerAnswer(owner))
    return result.success ? {} : issuesByField(result.error.issues)
  }, [owner, ownerSchema])

  const pendingChanges = useCallback(() => {
    const answers = getChangedPlacementAnswers(
      (rowsRef.current ?? []).map(toAnswer).filter((a) => answerSchema.safeParse(a).success),
      savedRowsRef.current,
    )
    const draft = ownerRef.current ? toOwnerAnswer(ownerRef.current) : null
    const ownerAnswer =
      draft && ownerSchema.safeParse(draft).success && isPlacementOwnerAnswerChanged(draft, savedOwnerRef.current) ? draft : null
    return { answers, owner: ownerAnswer }
  }, [answerSchema, ownerSchema])

  const markSaved = useCallback((changes: { answers: TPlacementSurveyAnswer[]; owner: TPlacementSurveyOwnerAnswer | null }) => {
    for (const a of changes.answers) savedRowsRef.current.set(a.accommodationId, a)
    if (changes.owner) savedOwnerRef.current = changes.owner
  }, [])

  const persist = useCallback(async () => {
    const changes = pendingChanges()
    if (changes.answers.length === 0 && !changes.owner) return
    await trpcClient.placementSurvey.save.mutate({ ownerId, ...changes })
    markSaved(changes)
  }, [trpcClient, ownerId, pendingChanges, markSaved])

  useEffect(() => {
    if (!rows || !owner) return
    const timer = setTimeout(() => {
      persist().catch(() => createToast({ priority: 'error', message: t('errorToast') }))
    }, AUTOSAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [rows, owner, persist, t])

  useEffect(() => () => void persist().catch(() => undefined), [persist])

  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.placementSurvey.getForm.queryKey() })

  const saveMutation = useMutation({
    mutationFn: persist,
    onSuccess: async () => {
      await invalidate()
      createToast({ priority: 'info', message: t('draftSavedToast') })
      router.push(dashboardHref)
    },
    onError: () => createToast({ priority: 'error', message: t('errorToast') }),
  })

  const submitMutation = useMutation({
    mutationFn: async () => {
      const changes = pendingChanges()
      const result = await trpcClient.placementSurvey.submit.mutate({ ownerId, ...changes })
      markSaved(changes)
      return result
    },
    onSuccess: async (result) => {
      await invalidate()
      router.refresh()
      if (result.missing.length === 0) {
        createToast({ priority: 'success', message: t('successToast') })
        router.push(dashboardHref)
        return
      }
      setMissing(result.missing)
      placementSurveyMissingModal.open()
    },
    onError: () => createToast({ priority: 'error', message: t('errorToast') }),
  })

  if (!rows || !owner) return null

  if (rows.length === 0) {
    return <p>{t('noResidences')}</p>
  }

  const updateRow = (accommodationId: number, patch: Partial<RowDraft>) =>
    setRows((current) => current?.map((row) => (row.accommodationId === accommodationId ? { ...row, ...patch } : row)) ?? null)
  const updateOwner = (patch: Partial<OwnerDraft>) => setOwner((current) => (current ? { ...current, ...patch } : current))

  const filledCount = rows.filter((row) => isPlacementAnswerFilled(toAnswer(row))).length
  const hasErrors = rowErrors.size > 0 || Object.keys(ownerErrors).length > 0
  const isBusy = saveMutation.isPending || submitMutation.isPending
  const figuresDisabled = isBusy || owner.sourceUnknown

  return (
    <div className={clsx('fr-p-3w fr-p-md-6w', styles.card)}>
      <fieldset className={clsx('fr-p-3w fr-mb-4w', styles.row, styles.global)}>
        <legend className="fr-h6 fr-mb-1w">{t('globalTitle')}</legend>
        <p className="fr-text--sm">{t('globalDescription')}</p>
        <div className="fr-grid-row fr-grid-row--gutters fr-grid-row--bottom">
          <div className="fr-col-12 fr-col-md-4">
            <Input
              className="fr-mb-0"
              label={t('globalAllocatedLabel')}
              hintText={t('globalAllocatedHint', { year: schoolYear })}
              disabled={figuresDisabled}
              state={ownerErrors.globalAllocatedCount ? 'error' : 'default'}
              stateRelatedMessage={ownerErrors.globalAllocatedCount}
              nativeInputProps={numberInputProps(owner.allocated, (allocated) => updateOwner({ allocated }))}
            />
          </div>
          <div className="fr-col-12 fr-col-md-4">
            <Input
              className="fr-mb-0"
              label={t('globalMleLabel')}
              hintText={t('globalMleHint')}
              disabled={figuresDisabled}
              state={ownerErrors.globalMleCount ? 'error' : 'default'}
              stateRelatedMessage={ownerErrors.globalMleCount}
              nativeInputProps={numberInputProps(owner.mle, (mle) => updateOwner({ mle }))}
            />
          </div>
          <div className="fr-col-12 fr-col-md-4">
            <Input
              className="fr-mb-0"
              label={t('globalRateLabel')}
              hintText={t('globalRateHint')}
              disabled={figuresDisabled}
              state={ownerErrors.globalMleRate ? 'error' : 'default'}
              stateRelatedMessage={ownerErrors.globalMleRate}
              nativeInputProps={numberInputProps(owner.rate, (rate) => updateOwner({ rate }), 100)}
            />
          </div>
        </div>
      </fieldset>

      <div
        className={clsx(
          'fr-flex fr-justify-content-space-between fr-align-items-center fr-flex-wrap fr-flex-gap-2v fr-pb-3w',
          styles.separator,
        )}
      >
        <h2 className="fr-h5 fr-mb-0">{t('residencesTitle')}</h2>
        <p className="fr-text--sm fr-text-mention--grey fr-mb-0" aria-live="polite">
          {t('progress', { filled: filledCount, total: rows.length })}
        </p>
      </div>

      <div className={clsx('fr-py-3w', styles.separator)}>
        <Checkbox
          className="fr-mb-0"
          options={[
            {
              label: t('sourceUnknown'),
              nativeInputProps: {
                checked: owner.sourceUnknown,
                onChange: (e) => updateOwner({ sourceUnknown: e.target.checked }),
                disabled: isBusy,
              },
            },
          ]}
        />
      </div>

      {rows.map((row) => {
        const errors = rowErrors.get(row.accommodationId) ?? {}
        const rowDisabled = figuresDisabled || row.notTracked
        return (
          <fieldset key={row.accommodationId} className={clsx('fr-py-3w', styles.separator, styles.row)}>
            <legend className="fr-text--bold fr-mb-2w">
              {row.name}
              {row.capacity !== null && (
                <Badge small noIcon className="fr-ml-1w">
                  {t('capacity', { count: row.capacity })}
                </Badge>
              )}
            </legend>
            <div className="fr-grid-row fr-grid-row--gutters fr-grid-row--bottom">
              <div className="fr-col-12 fr-col-md-4">
                <Input
                  className="fr-mb-0"
                  label={t('allocatedLabel')}
                  hintText={t('allocatedHint', { year: schoolYear })}
                  disabled={rowDisabled}
                  state={errors.allocatedCount ? 'error' : 'default'}
                  stateRelatedMessage={errors.allocatedCount}
                  nativeInputProps={numberInputProps(row.allocated, (allocated) => updateRow(row.accommodationId, { allocated }))}
                />
              </div>
              <div className="fr-col-12 fr-col-md-4">
                <Input
                  className="fr-mb-0"
                  label={t('mleLabel')}
                  hintText={t('mleHint')}
                  disabled={rowDisabled}
                  state={errors.mleCount ? 'error' : 'default'}
                  stateRelatedMessage={errors.mleCount}
                  nativeInputProps={numberInputProps(row.mle, (mle) => updateRow(row.accommodationId, { mle }))}
                />
              </div>
              <div className="fr-col-12 fr-col-md-4">
                <Checkbox
                  className="fr-mb-0"
                  options={[
                    {
                      label: t('notTracked'),
                      nativeInputProps: {
                        checked: row.notTracked,
                        disabled: figuresDisabled,
                        onChange: (e) =>
                          updateRow(row.accommodationId, {
                            notTracked: e.target.checked,
                            ...(e.target.checked ? { allocated: '', mle: '' } : {}),
                          }),
                      },
                    },
                  ]}
                />
              </div>
            </div>
          </fieldset>
        )
      })}

      <div className={clsx('fr-py-3w', styles.separator)}>
        <Input
          className="fr-mb-0"
          textArea
          label={t('commentLabel')}
          hintText={t('commentHint')}
          disabled={isBusy}
          state={ownerErrors.comment ? 'error' : 'default'}
          stateRelatedMessage={ownerErrors.comment}
          nativeTextAreaProps={{ value: owner.comment, maxLength: 2000, onChange: (e) => updateOwner({ comment: e.target.value }) }}
        />
      </div>

      <div className="fr-flex fr-justify-content-space-between fr-flex-wrap fr-flex-gap-4v fr-pt-3w">
        <Button priority="secondary" disabled={isBusy || hasErrors} onClick={() => saveMutation.mutate()}>
          {t('later')}
        </Button>
        <Button
          iconId="fr-icon-arrow-right-line"
          iconPosition="right"
          disabled={isBusy || hasErrors}
          onClick={() => submitMutation.mutate()}
        >
          {t('submit')}
        </Button>
      </div>

      <PlacementSurveyMissingModal missing={missing} dashboardHref={dashboardHref} />
    </div>
  )
}
