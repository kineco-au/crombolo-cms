import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

// The site's settings (story 058): a page directly below the home page that
// visitors never see, read by every page's footer.
export const siteSettings = pageType({
  name: 'Site Settings',
  description: "What every page's masthead and footer say",
  icon: 'icon-settings',
  siteSettings: true,
  properties: {
    tagline: { type: textstring, name: 'Tagline' },
    footerNote: { type: textarea, name: 'Footer note' },
  },
})
