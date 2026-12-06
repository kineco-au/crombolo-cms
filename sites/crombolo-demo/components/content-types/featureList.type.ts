import { pageType, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'
import { feature } from './feature.type.ts'

export const featureList = pageType({
  name: 'Feature List',
  description: 'Lists the features below it, filtered by category',
  icon: 'icon-thumbnail-list',
  variesByCulture: true,
  compositions: [seoFields],
  get allowChildren() {
    return [feature]
  },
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
          name: 'Introduction',
          description: 'A sentence or two under the heading',
          variesByCulture: true,
        },
      },
    },
  ],
})
