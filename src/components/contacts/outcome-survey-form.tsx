'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { useTRPC } from '~/server/trpc/client'

type Props = { token: string; initialAnswer: boolean | null }

const LINK_ERROR_CODES = ['BAD_REQUEST', 'NOT_FOUND']

export const OutcomeSurveyForm = ({ token, initialAnswer }: Props) => {
  const t = useTranslations('contactOutcomeSurvey')
  const trpc = useTRPC()
  const [answer, setAnswer] = useState(initialAnswer)
  const [editing, setEditing] = useState(initialAnswer === null)
  const statusRef = useRef<HTMLDivElement>(null)
  const yesRef = useRef<HTMLButtonElement>(null)
  const hasInteracted = useRef(false)

  const { mutate, isPending, error, variables } = useMutation(
    trpc.contacts.answerOutcomeSurvey.mutationOptions({
      onSuccess: ({ housingObtained }) => {
        setAnswer(housingObtained)
        setEditing(false)
      },
    }),
  )

  useEffect(() => {
    if (!hasInteracted.current) return
    if (editing) yesRef.current?.focus()
    else statusRef.current?.focus()
  }, [editing])

  const submit = (housingObtained: boolean) => {
    hasInteracted.current = true
    mutate({ token, housingObtained })
  }

  const edit = () => {
    hasInteracted.current = true
    setEditing(true)
  }

  const errorMessage = error ? t(LINK_ERROR_CODES.includes(error.data?.code ?? '') ? 'linkError' : 'error') : null

  return (
    <>
      <div role="status" tabIndex={-1} ref={statusRef}>
        {!editing && answer !== null && (
          <Alert
            as="h2"
            className="fr-mb-2w"
            severity="success"
            title={t('thanksTitle')}
            description={answer ? t('answeredYes') : t('answeredNo')}
          />
        )}
      </div>
      <div role="alert">{errorMessage && <Alert className="fr-mb-2w" severity="error" small description={errorMessage} />}</div>
      {editing ? (
        <ul className="fr-btns-group fr-btns-group--inline-md">
          <li>
            <Button
              ref={yesRef}
              onClick={() => submit(true)}
              disabled={isPending}
              aria-busy={isPending && variables?.housingObtained === true}
            >
              {t('yes')}
            </Button>
          </li>
          <li>
            <Button
              priority="secondary"
              onClick={() => submit(false)}
              disabled={isPending}
              aria-busy={isPending && variables?.housingObtained === false}
            >
              {t('no')}
            </Button>
          </li>
        </ul>
      ) : (
        <Button priority="tertiary" onClick={edit}>
          {t('edit')}
        </Button>
      )}
    </>
  )
}
