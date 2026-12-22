'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { useTRPC } from '~/server/trpc/client'

type Props = { token: string; initialAnswer: boolean | null }

export const OutcomeSurveyForm = ({ token, initialAnswer }: Props) => {
  const t = useTranslations('contactOutcomeSurvey')
  const trpc = useTRPC()
  const [answer, setAnswer] = useState(initialAnswer)
  const [editing, setEditing] = useState(initialAnswer === null)

  const { mutate, isPending, isError, variables } = useMutation(
    trpc.contacts.answerOutcomeSurvey.mutationOptions({
      onSuccess: ({ housingObtained }) => {
        setAnswer(housingObtained)
        setEditing(false)
      },
    }),
  )

  const submit = (housingObtained: boolean) => mutate({ token, housingObtained })

  return (
    <>
      <div role="status">
        {!editing && answer !== null && (
          <Alert
            className="fr-mb-2w"
            severity="success"
            title={t('thanksTitle')}
            description={answer ? t('answeredYes') : t('answeredNo')}
          />
        )}
      </div>
      <div role="alert">{isError && <Alert className="fr-mb-2w" severity="error" small description={t('error')} />}</div>
      {editing ? (
        <ul className="fr-btns-group fr-btns-group--inline-md">
          <li>
            <Button onClick={() => submit(true)} disabled={isPending} aria-busy={isPending && variables?.housingObtained === true}>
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
        <Button priority="tertiary" onClick={() => setEditing(true)}>
          {t('edit')}
        </Button>
      )}
    </>
  )
}
