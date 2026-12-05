import { dataType } from '@crombolo/crombolo/schema'

// The values are stored as they are, whatever the language: components/shared/
// categories.ts turns each into words from the dictionary.
export const featureCategory = dataType({
  name: 'Feature Category',
  editor: 'Umbraco.DropDown.Flexible',
  editorUi: 'Umb.PropertyEditorUi.Dropdown',
  config: { items: ['editing', 'structure', 'delivery'], multiple: false },
})
