import { CromboloLiveReload } from '@crombolo/next-integration/client'
import { PageTools } from '@crombolo/next-integration/components'
import type { ReactNode } from 'react'
import { crombolo } from '@/lib/crombolo'
import './globals.css'

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <CromboloLiveReload />
        <PageTools crombolo={crombolo} />
      </body>
    </html>
  )
}
