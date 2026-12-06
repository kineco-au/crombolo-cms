import {
  imageMediaPicker,
  pageType,
  richtext,
  seoFields,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { featureCategory } from '../../schema/data-types/featureCategory.type.ts'

export const feature = pageType({
  name: 'Feature',
  description: 'One thing the product does',
  icon: 'icon-lightbulb',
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
        summary: {
          type: textarea,
          name: 'Summary',
          description: 'Shown on the list of features',
          mandatory: true,
          variesByCulture: true,
        },
        category: { type: featureCategory, name: 'Category', mandatory: true },
        image: { type: imageMediaPicker, name: 'Image' },
        body: { type: richtext, name: 'Body', variesByCulture: true },
      },
    },
  ],
})
