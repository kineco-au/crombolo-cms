import { dataType } from '@crombolo/crombolo/schema'

export const linkPicker = dataType({
  name: 'Link',
  editor: 'Umbraco.UrlPicker.Single',
  editorUi: 'Umb.PropertyEditorUi.UrlPicker.Single',
})
