import {
  datePicker,
  imageMediaPicker,
  pageType,
  richtext,
  seoFields,
  tags,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { linksPicker } from '../data-types/linksPicker.type.ts'
import { personPicker } from '../data-types/personPicker.type.ts'

export const blogPost = pageType({
  name: 'Blog Post',
  description: 'A post with an author, a date and tags',
  icon: 'icon-edit',
  variesByCulture: true,
  compositions: [seoFields],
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
        excerpt: {
          type: textarea,
          name: 'Excerpt',
          description: 'Shown on the blog list',
          mandatory: true,
          variesByCulture: true,
        },
        body: { type: richtext, name: 'Body', variesByCulture: true },
      },
    },
    {
      name: 'Details',
      properties: {
        publishDate: { type: datePicker, name: 'Date', mandatory: true },
        author: { type: personPicker, name: 'Author' },
        image: { type: imageMediaPicker, name: 'Image' },
        tags: { type: tags, name: 'Tags', variesByCulture: true },
        related: {
          type: linksPicker,
          name: 'Read more',
          description: 'What the post is about, linked below it',
          variesByCulture: true,
        },
      },
    },
  ],
})
