import { dataType } from '@crombolo/crombolo/schema'

export const linkPicker = dataType({
  name: 'Link',
  editor: 'Umbraco.MultiUrlPicker',
  editorUi: 'Umb.PropertyEditorUi.MultiUrlPicker',
  config: { maxNumber: 1, minNumber: 0 },
})
