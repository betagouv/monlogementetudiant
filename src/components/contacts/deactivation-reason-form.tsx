'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { CONTACT_DEACTIVATION_REASONS, type EContactDeactivationReason } from '~/enums/contact-deactivation-reason'
import { useTRPC } from '~/server/trpc/client'

type Props = {
  token: string
  ownerName: string
  initialReason: EContactDeactivationReason | null
  requestedReason: EContactDeactivationReason | null
}

const LINK_ERROR_CODES = ['BAD_REQUEST', 'NOT_FOUND']

export const DeactivationReasonForm = ({ token, ownerName, initialReason, requestedReason }: Props) => {
  const t = useTranslations('contactDeactivationReason')
  const trpc = useTRPC()
  const [reason, setReason] = useState(requestedReason ? null : initialReason)
  const [editing, setEditing] = useState(!requestedReason && initialReason === null)
  const statusRef = useRef<HTMLDivElement>(null)
  const firstChoiceRef = useRef<HTMLButtonElement>(null)
  const hasInteracted = useRef(false)

  const { mutate, isPending, error, variables } = useMutation(
    trpc.contacts.answerDeactivationReason.mutationOptions({
      onSuccess: (saved) => {
        setReason(saved.reason)
        setEditing(false)
        const url = new URL(window.location.href)
        if (url.searchParams.has('reponse')) {
          url.searchParams.delete('reponse')
          window.history.replaceState(null, '', url)
        }
      },
      onError: () => setEditing(true),
    }),
  )

  useEffect(() => {
    if (!requestedReason) return
    const timer = setTimeout(() => mutate({ token, reason: requestedReason }), 0)
    return () => clearTimeout(timer)
  }, [requestedReason, token, mutate])

  useEffect(() => {
    if (!hasInteracted.current) return
    if (editing) firstChoiceRef.current?.focus()
    else statusRef.current?.focus()
  }, [editing])

  const submit = (choice: EContactDeactivationReason) => {
    hasInteracted.current = true
    mutate({ token, reason: choice })
  }

  const edit = () => {
    hasInteracted.current = true
    setEditing(true)
  }

  const errorMessage = error ? t(LINK_ERROR_CODES.includes(error.data?.code ?? '') ? 'linkError' : 'error') : null
  const saving = isPending && !editing

  return (
    <>
      <div role="status" tabIndex={-1} ref={statusRef}>
        {saving && <p>{t('saving')}</p>}
        {!editing && reason !== null && (
          <Alert as="h2" className="fr-mb-2w" severity="success" title={t('thanksTitle')} description={t(`answered.${reason}`)} />
        )}
      </div>
      <div role="alert">{errorMessage && <Alert className="fr-mb-2w" severity="error" small description={errorMessage} />}</div>
      {editing && (
        <>
          <p className="fr-text--lead">{t('question', { ownerName })}</p>
          <ul className="fr-btns-group fr-btns-group--inline-md">
            {CONTACT_DEACTIVATION_REASONS.map((choice, index) => (
              <li key={choice}>
                <Button
                  ref={index === 0 ? firstChoiceRef : undefined}
                  priority="secondary"
                  onClick={() => submit(choice)}
                  disabled={isPending}
                  aria-busy={isPending && variables?.reason === choice}
                >
                  {t(`choices.${choice}`)}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {!editing && reason !== null && (
        <ul className="fr-btns-group fr-btns-group--inline-md">
          <li>
            <Button linkProps={{ href: '/gestionnaire/se-connecter' }}>{t('manageContacts')}</Button>
          </li>
          <li>
            <Button priority="tertiary" onClick={edit}>
              {t('edit')}
            </Button>
          </li>
        </ul>
      )}
    </>
  )
}
