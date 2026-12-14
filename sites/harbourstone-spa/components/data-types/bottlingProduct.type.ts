import { dataType } from '@crombolo/crombolo/schema'

// The bottling's product in the shop (story 576): one. The Shop page links the
// product here, to its bottling's page.
export const bottlingProduct = dataType({
  name: 'Bottling Product',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
  config: { min: 0, max: 1 },
})
