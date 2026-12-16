import { contentPicker, pageType, textarea, textstring } from '@crombolo/crombolo/schema'

// A page below the home page that visitors never see, read by every page.
export const siteSettings = pageType({
  name: 'Site Settings',
  description: "What every page's header and footer say",
  icon: 'icon-settings',
  variesByCulture: true,
  siteSettings: true,
  tabs: [
    {
      name: 'Settings',
      properties: {
        banner: {
          type: textstring,
          name: 'Banner',
          description: 'Above the header on every page; leave it empty to show none',
          variesByCulture: true,
        },
        tagline: {
          type: textstring,
          name: 'Tagline',
          description: 'Under the name in the footer',
          variesByCulture: true,
        },
        footerNote: { type: textarea, name: 'Footer note', variesByCulture: true },
        repositoryUrl: { type: textstring, name: 'GitHub address' },
        instagramUrl: {
          type: textstring,
          name: 'Instagram address',
          description: 'Its icon is faded until it has one',
        },
        xUrl: {
          type: textstring,
          name: 'X address',
          description: 'Its icon is faded until it has one',
        },
      },
    },
    {
      name: 'Pages',
      properties: {
        editorsPage: { type: contentPicker, name: 'For editors' },
        developersPage: { type: contentPicker, name: 'For developers' },
        guidePage: {
          type: contentPicker,
          name: 'Getting started',
          description: 'Where the Get started button goes',
        },
        documentationPage: { type: contentPicker, name: 'Documentation' },
        contactPage: { type: contentPicker, name: 'Contact' },
      },
    },
  ],
})
