import { CromboloLiveReload } from '@crombolo/next-integration/client'
import { Analytics, PageTools } from '@crombolo/next-integration/components'
import type { ReactNode } from 'react'
import { SiteFooter } from '@/components/site-footer'
import { SiteHeader } from '@/components/site-header'
import { crombolo } from '@/lib/crombolo'
import './globals.css'

/**
 * The shell every page shares. The two faces come from Google Fonts, as on the
 * TSX Harbourstone; the theme in `globals.css` names a fallback for each. The
 * analytics tool set up in Crombolo counts each page (story 626), and in a preview
 * a click opens its field (story 827).
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="antialiased">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Outfit:wght@300;400;500&display=swap"
        />
      </head>
      <body className="bg-paper font-sans leading-normal font-light text-ink selection:bg-selection selection:text-ink">
        <SiteHeader />
        <main>{children}</main>
        <SiteFooter />
        <CromboloLiveReload />
        <Analytics crombolo={crombolo} />
        <PageTools crombolo={crombolo} />
      </body>
    </html>
  )
}
