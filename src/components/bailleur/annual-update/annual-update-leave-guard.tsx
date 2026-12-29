'use client'

import { createModal } from '@codegouvfr/react-dsfr/Modal'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

const TUNNEL_PREFIX = '/bailleur/mise-a-jour-annuelle'

const annualUpdateLeaveModal = createModal({ id: 'annual-update-leave-modal', isOpenedByDefault: false })

export function AnnualUpdateLeaveGuard({ remaining }: { remaining: number }) {
  const t = useTranslations('bailleur.annualUpdate.leaveModal')
  const router = useRouter()
  const [leaveHref, setLeaveHref] = useState<string | null>(null)

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname.startsWith(TUNNEL_PREFIX) || url.pathname === window.location.pathname) return
      event.preventDefault()
      event.stopPropagation()
      setLeaveHref(`${url.pathname}${url.search}${url.hash}`)
      annualUpdateLeaveModal.open()
    }

    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [])

  return (
    <annualUpdateLeaveModal.Component
      title={t('title')}
      buttons={[
        { children: t('leave'), priority: 'secondary', onClick: () => leaveHref && router.push(leaveHref) },
        { children: t('stay') },
      ]}
    >
      <p className="fr-mb-0">{t('description', { remaining })}</p>
    </annualUpdateLeaveModal.Component>
  )
}
