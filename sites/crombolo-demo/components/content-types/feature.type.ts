import {
  imageMediaPicker,
  pageType,
  richtext,
  seoFields,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { featureRole } from '../data-types/featureRole.type.ts'
import { featureStage } from '../data-types/featureStage.type.ts'
import { linksPicker } from '../data-types/linksPicker.type.ts'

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
        role: {
          type: featureRole,
          name: 'Role',
          description: 'Who the feature is for',
          mandatory: true,
        },
        stage: {
          type: featureStage,
          name: 'Stage',
          description:
            "Where it comes in that role's path: editors write, together, publish, reach; developers build, run",
          mandatory: true,
        },
        image: { type: imageMediaPicker, name: 'Image' },
        body: { type: richtext, name: 'Body', variesByCulture: true },
        related: {
          type: linksPicker,
          name: 'Read more',
          description: 'Pages that go further, listed below the body',
          variesByCulture: true,
        },
      },
    },
  ],
})
