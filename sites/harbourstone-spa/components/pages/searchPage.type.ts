import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

export const searchPage = pageType({
  name: 'Search Page',
  description: 'Lists the pages matching what a visitor searched for',
  icon: 'icon-search',
  siteSearch: false,
  tabs: [
    {
      name: 'Header',
      properties: {
        eyebrow: {
          type: textstring,
          name: 'Eyebrow',
          description: 'The small line above the heading',
        },
        title: { type: textstring, name: 'Title', mandatory: true },
        standfirst: {
          type: textarea,
          name: 'Standfirst',
          description: 'A sentence under the heading, shown before anyone has searched',
        },
      },
    },
  ],
})
