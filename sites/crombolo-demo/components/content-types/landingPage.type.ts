import { pageType, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'
import { pageBlocks } from '../data-types/pageBlocks.type.ts'

export const landingPage = pageType({
  name: 'Landing Page',
  description: 'A page for one audience, built from blocks like the home page',
  icon: 'icon-layout',
  variesByCulture: true,
  compositions: [seoFields],
  tabs: [
    {
      name: 'Content',
      properties: {
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
          variesByCulture: true,
          siteSearch: 'high',
        },
        intro: {
          type: textarea,
          name: 'Description',
          description: 'A sentence for search engines and sharing',
          variesByCulture: true,
        },
        blocks: {
          type: pageBlocks,
          name: 'Blocks',
          description:
            'Hero, feature rows, quotes and calls to action, in the order they should appear',
          variesByCulture: true,
        },
        umbracoUrlAlias: {
          type: textstring,
          name: 'Other addresses',
          description: 'Old addresses that also open this page, separated by commas',
        },
      },
    },
  ],
})
