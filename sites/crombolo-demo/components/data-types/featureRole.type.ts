import { dataType } from '@crombolo/crombolo/schema'

// The same words as components/shared/paths.ts, which orders them.
export const featureRole = dataType({
  name: 'Feature Role',
  editor: 'Umbraco.DropDown.Single',
  editorUi: 'Umb.PropertyEditorUi.Dropdown.Single',
  config: { items: ['editors', 'developers'] },
})
