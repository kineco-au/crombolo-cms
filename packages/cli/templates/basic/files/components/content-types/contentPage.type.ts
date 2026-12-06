import {
  imageMediaPicker,
  pageType,
  seoFields,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Content Page',
  description: 'A page with a title, an image and a description',
  allowAtRoot: true,
  compositions: [seoFields],
  get allowChildren() {
    return [contentPage]
  },
  seo: { description: '{description}', image: 'image' },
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
        image: { type: imageMediaPicker, name: 'Image' },
        description: {
          type: textarea,
          name: 'Description',
          description: 'A few sentences under the heading',
        },
      },
    },
  ],
})
