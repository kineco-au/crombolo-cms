import { numeric, pageType, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'
import { blogPost } from './blogPost.type.ts'

export const blogList = pageType({
  name: 'Blog',
  description: 'Lists the posts below it, newest first, a page at a time',
  icon: 'icon-newspaper',
  variesByCulture: true,
  compositions: [seoFields],
  get allowChildren() {
    return [blogPost]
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
          variesByCulture: true,
          siteSearch: 'high',
        },
        intro: {
          type: textarea,
          name: 'Introduction',
          description: 'A sentence or two under the heading',
          variesByCulture: true,
        },
        postsPerPage: { type: numeric, name: 'Posts per page' },
      },
    },
  ],
})
