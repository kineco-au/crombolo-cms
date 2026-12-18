import { dataType } from '@crombolo/crombolo/schema'

export const featuresPicker = dataType({
  name: 'Features',
  editor: 'Umbraco.DocumentPicker.Multiple',
  editorUi: 'Umb.PropertyEditorUi.DocumentPicker.Multiple',
  config: { allowedContentTypes: ['feature'] },
})
