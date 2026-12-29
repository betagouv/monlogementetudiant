'use client'

import type { FC, ReactNode } from 'react'
import { NewWindowHint } from '~/components/ui/new-window'
import { trackEvent } from '~/lib/tracking'
import { useTRPCClient } from '~/server/trpc/client'

interface SocialHousingApplicationLinkProps {
  href: string
  accommodationSlug: string
  children: ReactNode
}

export const SocialHousingApplicationLink: FC<SocialHousingApplicationLinkProps> = ({ href, accommodationSlug, children }) => {
  const trpcClient = useTRPCClient()

  const handleClick = () => {
    trpcClient.tracking.logSocialHousingClick.mutate({ accommodationSlug }).catch(() => undefined)
    trackEvent({ category: 'Logement', action: 'demande logement social', name: accommodationSlug })
  }

  return (
    <a
      className="fr-link fr-link--icon-right fr-icon-arrow-right-line fr-text--sm fr-mt-1v"
      href={href}
      rel="noopener noreferrer"
      target="_blank"
      onClick={handleClick}
    >
      {children}
      <NewWindowHint />
    </a>
  )
}
