import { blockType, textstring } from '@crombolo/crombolo/schema'

export const bulletList = blockType({
  key: '2219af33-aa62-42a7-a4c9-c18913c0be94',
  name: 'Bullet List',
  icon: 'icon-bulleted-list',
  allowInLibrary: true,
  properties: {
    listTitle: {
      key: '2b1c0d04-de93-40e7-a711-05b288e6dc4f',
      type: textstring,
      name: 'List Title',
    },
  },
})
