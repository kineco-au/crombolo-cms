import { formPicker, pageType, richtext, textarea, textstring } from '@crombolo/crombolo/schema'

export const contactPage = pageType({
  name: 'Contact Page',
  description: 'The form readers write to the desk with',
  icon: 'icon-message',
  properties: {
    title: { type: textstring, name: 'Title', mandatory: true },
    standfirst: { type: textarea, name: 'Standfirst' },
    // One of the forms in components/forms/; the page hands its alias to the
    // contact form island.
    contactForm: { type: formPicker, name: 'Form' },
    aside: { type: richtext, name: 'Beside the form' },
  },
})
