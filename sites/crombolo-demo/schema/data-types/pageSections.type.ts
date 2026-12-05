import { dataType } from '@crombolo/crombolo/schema'
import { expandableBlock } from '../../components/blocks/expandableBlock.type.ts'
import { textBlock } from '../../components/blocks/textBlock.type.ts'

export const pageSections = dataType({
  name: 'Page Sections',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [
    { element: expandableBlock, label: 'Expandable: {=title}' },
    { element: textBlock, label: 'Text' },
  ],
})
