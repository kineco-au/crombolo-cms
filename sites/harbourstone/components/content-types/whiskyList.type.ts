import { listViewContent, pageType, textarea, textstring } from '@crombolo/crombolo/schema'
import { expression } from './expression.type.ts'

// `collection` gives the backoffice a list view of the children instead of a
// tree branch, which is what a range of bottlings wants.
export const whiskyList = pageType({
  name: 'Whisky List',
  description: 'The range: a parent for the bottlings',
  icon: 'icon-bulleted-list',
  get allowChildren() {
    return [expression]
  },
  collection: listViewContent,
  tabs: [
    {
      name: 'Content',
      properties: {
        eyebrow: { type: textstring, name: 'Eyebrow', siteSearch: 'low' },
        title: { type: textstring, name: 'Title', mandatory: true, siteSearch: 'high' },
        standfirst: {
          type: textarea,
          name: 'Standfirst',
          description: 'A paragraph under the title',
        },
      },
    },
  ],
})
