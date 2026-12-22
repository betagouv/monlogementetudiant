'use client'

import clsx from 'clsx'
import { FC, InputHTMLAttributes, ReactNode, useId } from 'react'

/**
 * Range DSFR, repris de `@codegouvfr/react-dsfr/Range` (v1.32) et réduit à nos usages, pour
 * corriger son balisage : le paragraphe de message n'a d'`id` qu'en état erreur ou succès
 * (react-dsfr y pose un `id=""`, invalide).
 */
type RangeProps = {
  label: ReactNode
  hintText?: ReactNode
  min: number
  max: number
  step?: number
  prefix?: string
  suffix?: string
  hideMinMax?: boolean
  disabled?: boolean
  state?: 'default' | 'error' | 'success'
  stateRelatedMessage?: ReactNode
  nativeInputProps?: InputHTMLAttributes<HTMLInputElement>
  className?: string
  id?: string
}

export const Range: FC<RangeProps> = ({
  label,
  hintText,
  min,
  max,
  step,
  prefix,
  suffix,
  hideMinMax = false,
  disabled = false,
  state = 'default',
  stateRelatedMessage,
  nativeInputProps,
  className,
  id: explicitId,
}) => {
  const generatedId = `fr-range-${useId()}`
  const id = explicitId ?? generatedId
  const labelId = `${id}-label`
  const messagesWrapperId = `${id}-messages`
  const messageId = state === 'error' ? `${id}-message-error` : state === 'success' ? `${id}-message-valid` : undefined

  return (
    <div
      id={`${id}-group`}
      className={clsx(
        'fr-range-group',
        disabled && 'fr-range-group--disabled',
        state === 'error' && 'fr-range-group--error',
        state === 'success' && 'fr-range-group--valid',
        className,
      )}
    >
      <label className="fr-label" id={labelId}>
        {label}
        {hintText !== undefined && <span className="fr-hint-text">{hintText}</span>}
      </label>
      <div className={clsx('fr-range', step !== undefined && 'fr-range--step')} data-fr-prefix={prefix} data-fr-suffix={suffix}>
        <span className="fr-range__output" />
        <input
          {...nativeInputProps}
          type="range"
          id={id}
          name={id}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          aria-labelledby={labelId}
          aria-describedby={messagesWrapperId}
          aria-invalid={state === 'error'}
        />
        {!hideMinMax && (
          <>
            <span className="fr-range__min" aria-hidden>
              {min}
            </span>
            <span className="fr-range__max" aria-hidden>
              {max}
            </span>
          </>
        )}
      </div>
      <div className="fr-messages-group" id={messagesWrapperId} aria-live="polite">
        <p
          id={messageId}
          className={clsx('fr-message', state === 'error' && 'fr-message--error', state === 'success' && 'fr-message--valid')}
        >
          {stateRelatedMessage}
        </p>
      </div>
    </div>
  )
}
