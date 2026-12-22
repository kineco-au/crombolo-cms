import { dataType } from '@crombolo/crombolo/schema'

// The same words as a walkthrough's `way`, in docs/walkthroughs.
export const walkthroughWay = dataType({
  name: 'Walkthrough Way',
  editor: 'Umbraco.DropDown.Single',
  editorUi: 'Umb.PropertyEditorUi.Dropdown.Single',
  config: { items: ['command-line', 'back-office'] },
})
