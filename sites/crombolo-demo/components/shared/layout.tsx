import { type Child, type PageProps, SeoHead } from '@crombolo/crombolo'
import { SiteBanner } from './site-banner.tsx'
import { SiteFooter } from './site-footer.tsx'
import { SiteHeader } from './site-header.tsx'

/** The shell every page shares: head tags, the header, the page, the footer. */
export function Layout(props: PageProps & { children?: Child }) {
  const { model, nav, seo, culture, children } = props
  const home = nav.root()[0]
  const siteName = seo.siteName || home?.name || ''
  return (
    <html lang={culture ?? 'en-US'}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <SeoHead
          {...props}
          title={model.text('title') || model.name}
          description={model.text('excerpt') || model.text('summary') || model.text('intro')}
        />
      </head>
      <body class="flex min-h-screen flex-col bg-paper font-sans text-base/7 text-ink antialiased">
        <SiteBanner />
        <SiteHeader {...props} siteName={siteName} />
        <main class="flex-1 pb-16">{children}</main>
        <SiteFooter siteName={siteName} />
      </body>
    </html>
  )
}
