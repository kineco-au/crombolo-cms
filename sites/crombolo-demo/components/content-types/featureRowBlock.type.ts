import { blockType, imageMediaPicker, richtext, textstring } from '@crombolo/crombolo/schema'
import { linkPicker } from '../../schema/data-types/linkPicker.type.ts'

export const featureRowBlock = blockType({
  name: 'Feature Row',
  description: 'Words on one side, an image on the other',
  icon: 'icon-split-alt',
  tabs: [
    {
      name: 'Content',
      properties: {
        heading: { type: textstring, name: 'Heading', mandatory: true },
        text: { type: richtext, name: 'Text' },
        image: { type: imageMediaPicker, name: 'Image' },
        link: { type: linkPicker, name: 'Link' },
      },
    },
  ],
})
