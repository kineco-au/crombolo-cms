import { userGroup } from '@crombolo/crombolo/schema'

export const editors = userGroup({
  name: 'Editors',
  description: 'Give the final yes, which publishes an article',
  icon: 'icon-medal',
  sections: ['content', 'pages', 'media'],
  permissions: [
    'Umb.Document.Read',
    'Umb.Document.Create',
    'Umb.Document.Update',
    'Umb.Document.Delete',
    'Umb.Document.Publish',
    'Umb.Document.Unpublish',
    'Umb.Document.Move',
    'Umb.Document.Sort',
    'Crombolo.Media.Read',
    'Crombolo.Media.Update',
    'Crombolo.FormEntry.Read',
  ],
  languages: 'all',
})
