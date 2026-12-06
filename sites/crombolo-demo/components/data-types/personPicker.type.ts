import { dataType } from '@crombolo/crombolo/schema'

// People are Library elements, so one person can sign several blog posts, and a
// change to them shows on each.
export const personPicker = dataType({
  name: 'Person Picker',
  editor: 'Umbraco.ElementPicker',
  editorUi: 'Umb.PropertyEditorUi.ElementPicker',
  config: { allowedContentTypes: ['person'] },
})
