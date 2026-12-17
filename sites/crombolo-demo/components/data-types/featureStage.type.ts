import { dataType } from '@crombolo/crombolo/schema'

// The same words as components/shared/paths.ts, which orders them.
export const featureStage = dataType({
  name: 'Feature Stage',
  editor: 'Umbraco.DropDown.Single',
  editorUi: 'Umb.PropertyEditorUi.Dropdown.Single',
  config: { items: ['write', 'together', 'publish', 'reach', 'build', 'run'] },
})
