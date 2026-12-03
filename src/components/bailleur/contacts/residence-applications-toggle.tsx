'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import { createModal } from '@codegouvfr/react-dsfr/Modal'
import ToggleSwitch from '@codegouvfr/react-dsfr/ToggleSwitch'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { createToast } from '~/components/ui/createToast'
import { useTRPC } from '~/server/trpc/client'
import { buildHref } from '~/utils/preserve-query-params'

const suspendApplicationsModal = createModal({
  id: 'suspend-applications-modal',
  isOpenedByDefault: false,
})

interface Props {
  slug: string
}

export const ResidenceApplicationsToggle = ({ slug }: Props) => {
  const t = useTranslations('bailleur.contacts.applicationsToggle')
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const searchParams = useSearchParams()

  const { data } = useQuery(trpc.bailleur.listContactsByResidence.queryOptions({ slug }))
  const reception = data?.residence.reception
  const suspended = reception === 'suspended'
  const reason = data?.residence.applicationsSuspensionReason
  const suspendedHint = reason && reason !== 'manual' ? t(`autoSuspendedHint.${reason}`) : t('suspendedHint')

  const { mutate, isPending } = useMutation(
    trpc.bailleur.setApplicationsSuspended.mutationOptions({
      onSuccess: async ({ suspended }) => {
        suspendApplicationsModal.close()
        createToast({ priority: 'success', message: suspended ? t('suspendedSuccess') : t('resumedSuccess') })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: trpc.bailleur.listContactsByResidence.queryKey({ slug }) }),
          queryClient.invalidateQueries({ queryKey: trpc.bailleur.listResidencesWithContactCounts.queryKey() }),
        ])
      },
      onError: () => {
        createToast({ priority: 'error', message: t('error') })
      },
    }),
  )

  const onChange = (checked: boolean) => {
    if (checked) {
      mutate({ slug, suspended: false })
      return
    }
    suspendApplicationsModal.open()
  }

  if (reception === 'unpublished') {
    return <p className="fr-text--sm fr-mb-0">{t('unpublishedHint')}</p>
  }

  if (reception === 'excluded') {
    return (
      <div className="fr-flex fr-direction-column fr-align-items-start fr-flex-gap-2v">
        <p className="fr-text--sm fr-mb-0">{t('excludedHint')}</p>
        {data?.residence.canManageReception && (
          <Button
            priority="secondary"
            size="small"
            iconId="ri-settings-3-line"
            linkProps={{ href: buildHref('/bailleur/contacts/parametres', searchParams) }}
          >
            {t('excludedAction')}
          </Button>
        )}
      </div>
    )
  }

  return (
    <>
      <ToggleSwitch
        label={t('label')}
        helperText={suspended ? suspendedHint : t('openHint')}
        inputTitle={t('label')}
        checked={!suspended}
        disabled={isPending || !data}
        showCheckedHint={false}
        labelPosition="left"
        onChange={onChange}
      />

      <suspendApplicationsModal.Component
        title={t('modalTitle')}
        buttons={[
          { children: t('cancel'), priority: 'secondary', disabled: isPending },
          {
            children: t('confirm'),
            priority: 'primary',
            disabled: isPending,
            doClosesModal: false,
            onClick: () => mutate({ slug, suspended: true }),
          },
        ]}
      >
        <p>{t('modalDescription')}</p>
      </suspendApplicationsModal.Component>
    </>
  )
}
