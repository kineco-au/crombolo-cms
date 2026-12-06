import { blockType, textarea, textstring } from '@crombolo/crombolo/schema'
import { linkPicker } from '../../schema/data-types/linkPicker.type.ts'

export const callToActionBlock = blockType({
  name: 'Call to Action',
  description: 'A heading and a button',
  icon: 'icon-navigation-right',
  tabs: [
    {
      name: 'Content',
      properties: {
        heading: { type: textstring, name: 'Heading', mandatory: true },
        text: { type: textarea, name: 'Text' },
        link: { type: linkPicker, name: 'Button' },
      },
    },
  ],
})
