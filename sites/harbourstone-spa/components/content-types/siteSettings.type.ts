import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

export const siteSettings = pageType({
  name: 'Site Settings',
  description: "What every page's footer says",
  icon: 'icon-settings',
  siteSettings: true,
  properties: {
    address: { type: textstring, name: 'Address', description: 'The line after the wordmark' },
    footerNote: { type: textarea, name: 'Footer note' },
  },
})
