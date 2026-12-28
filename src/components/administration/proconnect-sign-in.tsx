'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import { ProConnectButton } from '@codegouvfr/react-dsfr/ProConnectButton'
import * as Sentry from '@sentry/nextjs'
import { useState } from 'react'
import { authClient } from '~/services/better-auth-client'

const SIGN_IN_PATH = '/administration/se-connecter'

export const ProConnectSignIn = ({ hasError }: { hasError: boolean }) => {
  const [failed, setFailed] = useState(false)

  const signIn = async () => {
    setFailed(false)
    try {
      const result = await authClient.signIn.social({
        provider: 'proconnect',
        callbackURL: '/administration/tableau-de-bord',
        errorCallbackURL: SIGN_IN_PATH,
      })
      if (result.error) setFailed(true)
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'proconnect-sign-in' } })
      setFailed(true)
    }
  }

  return (
    <div className="fr-flex fr-direction-column fr-flex-gap-4v">
      {hasError && !failed && (
        <Alert
          severity="error"
          small
          description="La connexion a échoué : aucun compte administrateur n'est associé à cette adresse ProConnect."
        />
      )}
      {failed && <Alert severity="error" small description="La connexion à ProConnect est indisponible. Veuillez réessayer." />}
      <ProConnectButton onClick={signIn} />
    </div>
  )
}
