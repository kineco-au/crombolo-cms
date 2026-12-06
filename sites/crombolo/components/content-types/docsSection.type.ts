import { pageType, richtext, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'
import { docsPage } from './docsPage.type.ts'
import { searchPage } from './searchPage.type.ts'

export const docsSection = pageType({
  name: 'Docs Section',
  description: 'The front page of the documentation, listing what is in it',
  icon: 'icon-book-alt',
  compositions: [seoFields],
  get allowChildren() {
    return [docsPage, searchPage]
  },
  tabs: [
    {
      name: 'Content',
      properties: {
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
        },
        standfirst: {
          type: textarea,
          name: 'Standfirst',
          description: 'A paragraph under the title',
        },
        body: { type: richtext, name: 'Body', description: 'Shown above the list of pages' },
      },
    },
  ],
})
