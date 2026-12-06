import { dataType } from '@crombolo/crombolo/schema'

// Element pickers narrowed to one element type each, so the picker offers only
// what the property can render.
export const featurePicker = dataType({
  name: 'Feature Picker',
  editor: 'Umbraco.ElementPicker',
  editorUi: 'Umb.PropertyEditorUi.ElementPicker',
  config: { allowedContentTypes: ['feature'] },
})
