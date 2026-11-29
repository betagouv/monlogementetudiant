'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import { PasswordInput } from '@codegouvfr/react-dsfr/blocks/PasswordInput'
import { Input } from '@codegouvfr/react-dsfr/Input'
import { zodResolver } from '@hookform/resolvers/zod'
import * as Sentry from '@sentry/nextjs'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FC, useMemo, useState } from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import { tss } from 'tss-react'
import { resendVerificationEmail } from '~/components/credentials-sign-in/actions'
import { createToast } from '~/components/ui/createToast'
import { RequiredLabel } from '~/components/ui/required-mark'
import { trackEvent } from '~/lib/tracking'
import { createZCredentialsSignInForm } from '~/schemas/credentials-sign-in/credentials-sign-in'
import { signInCredentials } from '~/services/better-auth-client'

/** N'accepte qu'un chemin local (« /mon-espace/to-do ») pour éviter toute redirection ouverte. */
const safeLocalPath = (path: string | undefined) => (path?.startsWith('/') && !path.startsWith('//') ? path : null)

export const CredentialsSignInForm: FC<{ callbackUrl?: string }> = ({ callbackUrl }) => {
  const t = useTranslations('login')
  const tSchemas = useTranslations('schemas')
  const schema = useMemo(() => createZCredentialsSignInForm(tSchemas), [tSchemas])
  const router = useRouter()
  const { classes } = useStyles()
  const [isLoading, setIsLoading] = useState(false)
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null)
  const [isResending, setIsResending] = useState(false)
  const [resent, setResent] = useState(false)

  const loginForm = useForm({
    defaultValues: {
      email: '',
      password: '',
    },
    resolver: zodResolver(schema),
  })
  const { formState, getValues, handleSubmit, register } = loginForm

  const onSubmit = async () => {
    const data = getValues()
    setIsLoading(true)
    setUnverifiedEmail(null)
    setResent(false)

    try {
      const result = await signInCredentials(data.email, data.password)

      if ('error' in result) {
        if (result.code === 'EMAIL_NOT_VERIFIED') {
          trackEvent({ category: 'Authentification', action: 'connexion etudiant', name: 'email-non-verifie' })
          setUnverifiedEmail(data.email)
        } else {
          trackEvent({ category: 'Authentification', action: 'connexion etudiant', name: 'erreur' })
          createToast({
            priority: 'error',
            message: t('invalidCredentials'),
          })
        }
      } else if (result.success) {
        trackEvent({ category: 'Authentification', action: 'connexion etudiant', name: 'succes' })
        createToast({
          priority: 'success',
          message: t('successToast'),
        })
        router.push((result.user?.role === 'user' && safeLocalPath(callbackUrl)) || result.redirectUrl)
        router.refresh()
      } else {
        trackEvent({ category: 'Authentification', action: 'connexion etudiant', name: 'erreur' })
        createToast({
          priority: 'error',
          message: t('errorToast'),
        })
      }
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'credentials-sign-in' } })
      trackEvent({ category: 'Authentification', action: 'connexion etudiant', name: 'erreur' })
      createToast({
        priority: 'error',
        message: t('errorToast'),
      })
    } finally {
      setIsLoading(false)
    }
  }

  const onResend = async () => {
    if (!unverifiedEmail) return
    setIsResending(true)

    try {
      await resendVerificationEmail(unverifiedEmail)
      trackEvent({ category: 'Authentification', action: 'connexion etudiant', name: 'renvoi-verification' })
      setResent(true)
      createToast({
        priority: 'success',
        message: t('unverified.resendSuccess'),
      })
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'credentials-sign-in', step: 'resend-verification' } })
      createToast({
        priority: 'error',
        message: t('unverified.resendError'),
      })
    } finally {
      setIsResending(false)
    }
  }

  return (
    <FormProvider {...loginForm}>
      <form onSubmit={handleSubmit(onSubmit)}>
        <div className={classes.formContainer}>
          {unverifiedEmail && (
            <Alert
              severity="error"
              title={t('unverified.title')}
              description={
                <div className={classes.alertContent}>
                  <p>{t('unverified.description')}</p>
                  <Button type="button" priority="secondary" disabled={isResending || resent} onClick={onResend}>
                    {isResending ? t('unverified.resending') : resent ? t('unverified.resendSuccess') : t('unverified.resendCta')}
                  </Button>
                </div>
              }
            />
          )}
          <div className={classes.inputContainer}>
            <Input
              label={<RequiredLabel>{t('labels.email')}</RequiredLabel>}
              state={formState.errors.email ? 'error' : undefined}
              stateRelatedMessage={formState.errors.email?.message}
              nativeInputProps={{
                ...register('email'),
                inputMode: 'email',
                autoComplete: 'email',
              }}
            />
            <PasswordInput
              label={<RequiredLabel>{t('labels.password')}</RequiredLabel>}
              messagesHint=""
              messages={formState.errors.password ? [{ severity: 'error', message: formState.errors.password.message ?? '' }] : []}
              nativeInputProps={{
                ...register('password'),
                autoComplete: 'current-password',
              }}
            />
          </div>
          <div>
            <Link className="fr-link" href="/mot-de-passe-oublie">
              {t('labels.forgotPassword')}
            </Link>
          </div>
          <Button type="submit" iconPosition="right" iconId={isLoading ? 'ri-loader-4-line' : 'ri-arrow-right-line'} disabled={isLoading}>
            {isLoading ? t('labels.loading') : t('labels.cta')}
          </Button>
        </div>
      </form>
    </FormProvider>
  )
}

const useStyles = tss.create({
  inputContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  formContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  alertContent: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    alignItems: 'flex-start',
  },
})
