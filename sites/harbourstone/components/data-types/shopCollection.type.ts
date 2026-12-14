import { dataType } from '@crombolo/crombolo/schema'

// The collection a Shop Collection page lists (story 576).
export const shopCollection = dataType({
  name: 'Shop Collection',
  editor: 'Crombolo.Commerce.Collection',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceCollection',
})
