'use client'

import { useEffect } from 'react'

const POLL_MS = 50
const MAX_WAIT_MS = 10_000

const isDsfrReady = () => typeof (window as { dsfr?: unknown }).dsfr === 'function'

export function useOpenModalWhenDsfrReady(open: () => void, shouldOpen: () => boolean, deps: unknown[]) {
  useEffect(() => {
    if (!shouldOpen()) return
    const startedAt = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    const tryOpen = () => {
      if (isDsfrReady()) {
        open()
        return
      }
      if (Date.now() - startedAt < MAX_WAIT_MS) timer = setTimeout(tryOpen, POLL_MS)
    }
    tryOpen()
    return () => clearTimeout(timer)
  }, deps)
}
