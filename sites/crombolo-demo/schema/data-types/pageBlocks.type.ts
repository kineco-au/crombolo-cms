import { dataType } from '@crombolo/crombolo/schema'
import { callToActionBlock } from '../../components/content-types/callToActionBlock.type.ts'
import { featureRowBlock } from '../../components/content-types/featureRowBlock.type.ts'
import { heroBlock } from '../../components/content-types/heroBlock.type.ts'
import { quoteBlock } from '../../components/content-types/quoteBlock.type.ts'

// The blocks a page is built from. Each renders with its own file in
// components/content-types/, through <Blocks>, so a new kind of block is one new file.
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
