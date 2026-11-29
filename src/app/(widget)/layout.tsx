import { headers } from 'next/headers'
import { Suspense } from 'react'
import { WidgetCampaignProvider } from '~/components/widget/widget-campaign-context'
import { WidgetLoadTracker } from '~/components/widget/widget-load-tracker'
import WidgetMatomo from '~/components/widget/widget-matomo'
import styles from './layout.module.css'

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
}

export default async function WidgetLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const nonce = (await headers()).get('x-nonce') ?? undefined
  return (
    // Le widget est intégré en iframe dans des pages disposant de leur propre <main> (RGAA 9.2).
    <div className={styles.container}>
      <Suspense>
        <WidgetMatomo nonce={nonce} />
      </Suspense>
      <Suspense>
        <WidgetCampaignProvider>
          <WidgetLoadTracker />
          {children}
        </WidgetCampaignProvider>
      </Suspense>
    </div>
  )
}
