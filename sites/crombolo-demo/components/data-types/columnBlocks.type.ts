import { dataType } from '@crombolo/crombolo/schema'
import { pointBlock } from '../content-types/pointBlock.type.ts'
import { rolePanelBlock } from '../content-types/rolePanelBlock.type.ts'

export const columnBlocks = dataType({
  name: 'Column Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [
    { element: pointBlock, label: 'Point: {=heading}' },
    { element: rolePanelBlock, label: 'Role panel: {=heading}' },
  ],
})
