import {
  formPicker,
  pageType,
  richtext,
  seoFields,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'

export const contactPage = pageType({
  name: 'Contact Page',
  description: 'A contact form and some words beside it',
  icon: 'icon-message',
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
        intro: {
          type: textarea,
          name: 'Introduction',
          description: 'A sentence or two under the heading',
          variesByCulture: true,
        },
        enquiryForm: { type: formPicker, name: 'Form' },
        aside: { type: richtext, name: 'Beside the form', variesByCulture: true },
      },
    },
  ],
})
