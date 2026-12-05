import { userGroup } from '@crombolo/crombolo/schema'

export const writers = userGroup({
  name: 'Writers',
  description: 'Draft articles and send them for approval; they never publish',
  icon: 'icon-edit',
  sections: ['content', 'pages', 'media'],
  permissions: [
    'Umb.Document.Read',
    'Umb.Document.Create',
    'Umb.Document.Update',
    'Crombolo.Media.Read',
    'Crombolo.Media.Update',
  ],
  languages: 'all',
})
