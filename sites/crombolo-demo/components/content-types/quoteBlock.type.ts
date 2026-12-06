import { blockType, textarea, textstring } from '@crombolo/crombolo/schema'

export const quoteBlock = blockType({
  name: 'Quote',
  description: 'Something someone said',
  icon: 'icon-quote',
  tabs: [
    {
      name: 'Content',
      properties: {
        quote: { type: textarea, name: 'Quote', mandatory: true },
        attribution: { type: textstring, name: 'Who said it' },
      },
    },
  ],
})
