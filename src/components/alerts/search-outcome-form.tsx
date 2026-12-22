'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { ESearchOutcomeAnswer, SEARCH_OUTCOME_ANSWERS } from '~/enums/search-outcome'
import { useTRPC } from '~/server/trpc/client'

type Props = { token: string; initialAnswer: ESearchOutcomeAnswer | null; requestedAnswer: ESearchOutcomeAnswer | null }

const LINK_ERROR_CODES = ['BAD_REQUEST', 'NOT_FOUND']

export const SearchOutcomeForm = ({ token, initialAnswer, requestedAnswer }: Props) => {
  const t = useTranslations('searchOutcome')
  const trpc = useTRPC()
  const [answer, setAnswer] = useState(requestedAnswer ? null : initialAnswer)
  const [editing, setEditing] = useState(!requestedAnswer && initialAnswer === null)
  const statusRef = useRef<HTMLDivElement>(null)
  const firstChoiceRef = useRef<HTMLButtonElement>(null)
  const hasInteracted = useRef(false)

  const { mutate, isPending, error, variables } = useMutation(
    trpc.alerts.answerSearchOutcome.mutationOptions({
      onSuccess: (saved) => {
        setAnswer(saved.answer)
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
    if (!requestedAnswer) return
    const timer = setTimeout(() => mutate({ token, answer: requestedAnswer }), 0)
    return () => clearTimeout(timer)
  }, [requestedAnswer, token, mutate])

  useEffect(() => {
    if (!hasInteracted.current) return
    if (editing) firstChoiceRef.current?.focus()
    else statusRef.current?.focus()
  }, [editing])

  const submit = (choice: ESearchOutcomeAnswer) => {
    hasInteracted.current = true
    mutate({ token, answer: choice })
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
        {!editing && answer !== null && (
          <Alert as="h2" className="fr-mb-2w" severity="success" title={t('thanksTitle')} description={t(`answered.${answer}`)} />
        )}
      </div>
      <div role="alert">{errorMessage && <Alert className="fr-mb-2w" severity="error" small description={errorMessage} />}</div>
      {editing && (
        <>
          <p className="fr-text--lead">{t('question')}</p>
          <ul className="fr-btns-group fr-btns-group--inline-md">
            {SEARCH_OUTCOME_ANSWERS.map((choice, index) => (
              <li key={choice}>
                <Button
                  ref={index === 0 ? firstChoiceRef : undefined}
                  priority="secondary"
                  onClick={() => submit(choice)}
                  disabled={isPending}
                  aria-busy={isPending && variables?.answer === choice}
                >
                  {t(`choices.${choice}`)}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {!editing && answer !== null && (
        <ul className="fr-btns-group fr-btns-group--inline-md">
          {answer === ESearchOutcomeAnswer.STILL_SEARCHING && (
            <li>
              <Button linkProps={{ href: '/mon-espace/alertes' }}>{t('manageAlerts')}</Button>
            </li>
          )}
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
