import { userGroup } from '@crombolo/crombolo/schema'

export const subEditors = userGroup({
  name: 'Sub-editors',
  description: 'Check copy, facts and headlines: the first stage of article approval',
  icon: 'icon-checkbox',
  sections: ['site', 'pages', 'media'],
  permissions: [
    'Umb.Document.Read',
    'Umb.Document.Create',
    'Umb.Document.Update',
    'Umb.Document.Sort',
    'Crombolo.Media.Read',
    'Crombolo.Media.Update',
  ],
  languages: 'all',
})
