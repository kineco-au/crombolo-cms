import { blockType, textarea, textstring } from '@crombolo/crombolo/schema'
import { linkPicker } from '../data-types/linkPicker.type.ts'

export const pointBlock = blockType({
  name: 'Point',
  description: 'A heading, a sentence or two and a link',
  icon: 'icon-flag',
  tabs: [
    {
      name: 'Content',
      properties: {
        heading: { type: textstring, name: 'Heading', mandatory: true },
        text: { type: textarea, name: 'Text' },
        link: { type: linkPicker, name: 'Link' },
      },
    },
  ],
})
