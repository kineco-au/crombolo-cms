import { blockType, imageMediaPicker, richtext, textstring } from '@crombolo/crombolo/schema'
import { featureRole } from '../data-types/featureRole.type.ts'

export const rolePanelBlock = blockType({
  name: 'Role Panel',
  description: 'A way in for one role, with its stages and a button to its page',
  icon: 'icon-user',
  tabs: [
    {
      name: 'Content',
      properties: {
        role: { type: featureRole, name: 'Role', mandatory: true },
        heading: { type: textstring, name: 'Heading', mandatory: true },
        text: { type: richtext, name: 'Text' },
        image: { type: imageMediaPicker, name: 'Image' },
      },
    },
  ],
})
