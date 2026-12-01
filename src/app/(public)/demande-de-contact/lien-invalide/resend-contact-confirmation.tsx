'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import { useTranslations } from 'next-intl'
import { useActionState } from 'react'
import { resendContactConfirmationLink } from './actions'

export const ResendContactConfirmation = ({ token }: { token: string }) => {
  const t = useTranslations('contactConfirmationLink')
  const [state, action, isPending] = useActionState(resendContactConfirmationLink.bind(null, token), null)

  if (state && state.status !== 'error') {
    return (
      <>
        <Alert severity={state.status === 'gone' ? 'warning' : 'success'} small description={t(state.status)} />
        {state.status === 'gone' && (
          <Button className="fr-mt-4w" priority="secondary" linkProps={{ href: '/trouver-un-logement-etudiant' }}>
            {t('search')}
          </Button>
        )}
      </>
    )
  }

  return (
    <form action={action}>
      {state?.status === 'error' && <Alert className="fr-mb-2w" severity="error" small description={t('error')} />}
      <Button type="submit" disabled={isPending}>
        {t('resend')}
      </Button>
    </form>
  )
}
