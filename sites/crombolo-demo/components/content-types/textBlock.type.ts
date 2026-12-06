import { blockType, richtext } from '@crombolo/crombolo/schema'

export const textBlock = blockType({
  name: 'Text',
  description: 'Text between other sections',
  icon: 'icon-article',
  tabs: [{ name: 'Content', properties: { body: { type: richtext, name: 'Text' } } }],
})
