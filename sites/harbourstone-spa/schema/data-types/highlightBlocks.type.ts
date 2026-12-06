import { dataType } from '@crombolo/crombolo/schema'
import { highlight } from '../../components/content-types/highlight.type.ts'

// Highlights are blocks of the one `highlight` element type, written in place on
// the page rather than picked from the Library. The Next.js app renders each
// through `<BlockList>` with a component per type (`web/components/highlights.tsx`);
// the home page maps the same type to a figure instead.
export const highlightBlocks = dataType({
  name: 'Highlight Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: highlight, label: '{=heading}' }],
})
