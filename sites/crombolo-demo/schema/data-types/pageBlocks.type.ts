import { dataType } from '@crombolo/crombolo/schema'
import { callToActionBlock } from '../../components/blocks/callToActionBlock.type.ts'
import { featureRowBlock } from '../../components/blocks/featureRowBlock.type.ts'
import { heroBlock } from '../../components/blocks/heroBlock.type.ts'
import { quoteBlock } from '../../components/blocks/quoteBlock.type.ts'

// The blocks a page is built from. Each renders with its own file in
// components/blocks/, through <Blocks>, so a new kind of block is one new file.
export const pageBlocks = dataType({
  name: 'Page Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [
    { element: heroBlock, label: 'Hero: {=heading}' },
    { element: featureRowBlock, label: 'Feature row: {=heading}' },
    { element: quoteBlock, label: 'Quote: {=attribution}' },
    { element: callToActionBlock, label: 'Call to action: {=heading}' },
  ],
})
