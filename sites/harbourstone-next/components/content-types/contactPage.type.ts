import {
  formPicker,
  imageMediaPicker,
  pageType,
  richtext,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'

// A page type of its own rather than another `contentPage`: the layout is a form
// beside an address panel, which is a different thing from prose with a picture,
// and branching one template on which properties happen to be filled is how a
// view becomes unreadable.
export const contactPage = pageType({
  name: 'Contact Page',
  description: 'A form and the details beside it',
  icon: 'icon-message',
  tabs: [
    {
      name: 'Header',
      properties: {
        eyebrow: { type: textstring, name: 'Eyebrow', siteSearch: 'low' },
        title: { type: textstring, name: 'Title', mandatory: true, siteSearch: 'high' },
        standfirst: { type: textarea, name: 'Standfirst' },
      },
    },
    {
      name: 'Form',
      properties: {
        // `formPicker` is seeded with the other built-in data types, so a property can
        // use it with no file of its own. The value is the key of a form in
        // `components/forms/`, which the Delivery API answers with its alias and name, or
        // whole when expanded: see `web/components/contact-page.tsx`.
        enquiryForm: {
          type: formPicker,
          name: 'Form',
          description: 'Leave empty for a page that only gives the address.',
        },
      },
    },
    {
      name: 'Details',
      properties: {
        asideEyebrow: { type: textstring, name: 'Eyebrow' },
        asideHeading: { type: textstring, name: 'Heading' },
        asideBody: { type: richtext, name: 'Address and contact' },
        asideImage: { type: imageMediaPicker, name: 'Image' },
      },
    },
  ],
})
