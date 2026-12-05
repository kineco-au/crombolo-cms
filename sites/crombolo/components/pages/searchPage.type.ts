import { pageType, seoFields, textstring } from '@crombolo/crombolo/schema'

export const searchPage = pageType({
  name: 'Search Page',
  description: 'Lists the documentation pages matching what a visitor searched for',
  icon: 'icon-search',
  compositions: [seoFields],
  siteSearch: false,
  tabs: [
    {
      name: 'Content',
      properties: {
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
        },
      },
    },
  ],
})
