import {
  contentPicker,
  pageType,
  richtext,
  seoFields,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { featuresPicker } from '../data-types/featuresPicker.type.ts'
import { walkthroughWay } from '../data-types/walkthroughWay.type.ts'

export const walkthroughPage = pageType({
  name: 'Walkthrough',
  description: 'Something to set up, a step at a time',
  icon: 'icon-ordered-list',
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
        start: {
          type: contentPicker,
          name: 'Starts from',
          description: 'The walkthrough that sets up the site this one builds on',
        },
        way: {
          type: walkthroughWay,
          name: 'Way',
          description: 'How it is done: by command, or in the back office',
        },
        pair: {
          type: contentPicker,
          name: 'The other way',
          description: 'The walkthrough that reaches the same result the other way',
        },
        features: {
          type: featuresPicker,
          name: 'Sets up',
          description: 'The features it sets up, which link back to it',
        },
        body: {
          type: richtext,
          name: 'Body',
          description: 'Every step on one page, shown until the steps can be shown one at a time',
          variesByCulture: true,
        },
        walkthrough: {
          type: textarea,
          name: 'Steps',
          description: 'Written by the docs build: the steps, shown one at a time',
          variesByCulture: true,
          siteSearch: false,
        },
        umbracoUrlName: {
          type: textstring,
          name: 'Address',
          description: "The last part of the page's address; taken from its name when empty",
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
      },
    },
  ],
})
