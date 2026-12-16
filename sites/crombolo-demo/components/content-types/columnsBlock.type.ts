import { blockType } from '@crombolo/crombolo/schema'
import { columnBlocks } from '../data-types/columnBlocks.type.ts'

export const columnsBlock = blockType({
  name: 'Columns',
  description: 'Points or role panels side by side',
  icon: 'icon-grid',
  tabs: [
    {
      name: 'Content',
      properties: { columns: { type: columnBlocks, name: 'Columns' } },
    },
  ],
})
