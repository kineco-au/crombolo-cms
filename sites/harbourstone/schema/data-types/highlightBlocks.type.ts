import { dataType } from '@crombolo/crombolo/schema'
import { highlight } from '../../components/content-types/highlight.type.ts'

// Highlights are blocks of the one `highlight` element type, written in place on
// the page rather than picked from the Library. Each renders with its own
// component, `components/content-types/highlight.tsx`, through `<Blocks>`; the home page
// maps the same type to a figure instead (story 184).
export const highlightBlocks = dataType({
  name: 'Highlight Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: highlight, label: '{=heading}' }],
})
