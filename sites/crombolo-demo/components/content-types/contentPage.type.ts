import {
  imageMediaPicker,
  pageType,
  richtext,
  seoFields,
  textarea,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'
import { pageSections } from '../data-types/pageSections.type.ts'
import { walkthroughPage } from './walkthroughPage.type.ts'

export const contentPage = pageType({
  name: 'Content Page',
  description: 'A page of text with an image',
  variesByCulture: true,
  compositions: [seoFields],
  get allowChildren() {
    return [contentPage, walkthroughPage]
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
        image: { type: imageMediaPicker, name: 'Image' },
        body: { type: richtext, name: 'Body', variesByCulture: true },
        umbracoUrlName: {
          type: textstring,
          name: 'Address',
          description: "The last part of the page's address; taken from its name when empty",
        },
        sections: {
          type: pageSections,
          name: 'Sections',
          description:
            'Text and expandable sections above the body, in the order they should appear',
          variesByCulture: true,
        },
        steps: {
          type: trueFalse,
          name: 'Steps',
          description:
            'Take readers through the pages below this one with previous and next buttons',
        },
        umbracoUrlAlias: {
          type: textstring,
          name: 'Other addresses',
          description: 'Old addresses that also open this page, separated by commas',
        },
        editUrl: {
          type: textstring,
          name: 'Suggest a change',
          description: 'Where readers can suggest a change to this page',
        },
        wayIn: {
          type: trueFalse,
          name: 'One of several ways in',
          description: 'A step readers choose one of: each goes on to the step after them all',
        },
      },
    },
  ],
})
