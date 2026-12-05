import {
  contentPicker,
  pageType,
  richtext,
  seoFields,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { featurePicker } from '../../schema/data-types/featurePicker.type.ts'
import { stepPicker } from '../../schema/data-types/stepPicker.type.ts'

export const developerPage = pageType({
  name: 'Developer Page',
  description: 'What developers get, with a code sample and getting-started steps',
  icon: 'icon-code',
  compositions: [seoFields],
  get allowChildren() {
    return [developerPage]
  },
  tabs: [
    {
      name: 'Header',
      properties: {
        eyebrow: {
          type: textstring,
          name: 'Eyebrow',
          description: 'The small line above the heading',
        },
        title: { type: textstring, name: 'Title', mandatory: true },
        standfirst: {
          type: textarea,
          name: 'Standfirst',
          description: 'A paragraph under the title',
        },
      },
    },
    {
      name: 'Templates',
      properties: {
        codeHeading: { type: textstring, name: 'Heading' },
        codeIntro: { type: textarea, name: 'Introduction' },
        codeSample: {
          type: textarea,
          name: 'Code sample',
          description: 'Shown exactly as typed, in a code block',
        },
      },
    },
    {
      name: 'Toolkit',
      properties: {
        toolkitHeading: { type: textstring, name: 'Heading' },
        toolkit: {
          type: featurePicker,
          name: 'Features',
          description: 'Picked from the Library; shown as a grid',
        },
      },
    },
    {
      name: 'Getting started',
      properties: {
        stepsHeading: { type: textstring, name: 'Heading' },
        steps: {
          type: stepPicker,
          name: 'Steps',
          description: 'Picked from the Library; numbered in the order picked',
        },
        nextSteps: { type: richtext, name: 'After the steps' },
      },
    },
    {
      name: 'Redirect',
      properties: {
        umbracoRedirect: {
          type: contentPicker,
          name: 'Send visitors to',
          description: 'When set, visitors who open this page are taken to the chosen page instead',
        },
      },
    },
  ],
})
