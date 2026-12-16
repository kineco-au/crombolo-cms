import { dataType } from '@crombolo/crombolo/schema'

export const linksPicker = dataType({
  name: 'Links',
  editor: 'Umbraco.MultiUrlPicker',
  editorUi: 'Umb.PropertyEditorUi.MultiUrlPicker',
  config: { minNumber: 0 },
})
