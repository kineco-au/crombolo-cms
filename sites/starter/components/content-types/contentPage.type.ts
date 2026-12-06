import { pageType, richtext, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'
import { searchPage } from './searchPage.type.ts'

export const contentPage = pageType({
  name: 'Content Page',
  description: 'A page with a main column and a sidebar',
  allowAtRoot: true,
  compositions: [seoFields],
  get allowChildren() {
    return [contentPage, searchPage]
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
          siteSearch: 'high',
        },
        intro: {
          type: textarea,
          name: 'Introduction',
          description: 'A sentence or two under the heading',
        },
        bodyText: { type: richtext, name: 'Body' },
      },
    },
    {
      name: 'Sidebar',
      properties: {
        sidebarHeading: { type: textstring, name: 'Heading', siteSearch: 'low' },
        sidebarText: {
          type: richtext,
          name: 'Text',
          description: 'Leave empty for a single-column page',
          siteSearch: 'low',
        },
      },
    },
  ],
})
