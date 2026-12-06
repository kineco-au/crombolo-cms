import { blockType, richtext, textstring } from '@crombolo/crombolo/schema'

export const expandableBlock = blockType({
  name: 'Expandable section',
  description: 'A title that opens the text below it',
  icon: 'icon-navigation-down',
  tabs: [
    {
      name: 'Content',
      properties: {
        title: { type: textstring, name: 'Title', mandatory: true },
        body: { type: richtext, name: 'Text' },
      },
    },
  ],
})
