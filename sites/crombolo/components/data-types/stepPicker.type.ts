import { dataType } from '@crombolo/crombolo/schema'

export const stepPicker = dataType({
  name: 'Step Picker',
  editor: 'Umbraco.ElementPicker',
  editorUi: 'Umb.PropertyEditorUi.ElementPicker',
  config: { allowedContentTypes: ['step'] },
})
