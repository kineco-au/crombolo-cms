import { pageType, richtext, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'
import { featurePicker } from '../../schema/data-types/featurePicker.type.ts'
import { developerPage } from './developerPage.type.ts'
import { docsSection } from './docsSection.type.ts'

export const homePage = pageType({
  name: 'Home Page',
  description: 'The landing page, written for the people who choose a CMS',
  icon: 'icon-home',
  allowAtRoot: true,
  compositions: [seoFields],
  get allowChildren() {
    return [developerPage, docsSection]
  },
  tabs: [
    {
      name: 'Hero',
      properties: {
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
        },
        strapline: {
          type: textarea,
          name: 'Strapline',
          description: 'A sentence or two under the heading',
        },
        heroCtaLabel: {
          type: textstring,
          name: 'Button',
          description: 'Jumps to the closing call to action. Leave empty for no button.',
        },
      },
    },
    {
      name: 'Why switch',
      properties: {
        whyHeading: { type: textstring, name: 'Heading' },
        whyIntro: { type: textarea, name: 'Introduction' },
        reasons: {
          type: featurePicker,
          name: 'Reasons',
          description: 'Picked from the Library; shown as cards',
        },
      },
    },
    {
      name: 'Editors',
      properties: {
        editorsHeading: { type: textstring, name: 'Heading' },
        editorsIntro: { type: textarea, name: 'Introduction' },
        editorFeatures: {
          type: featurePicker,
          name: 'Features',
          description: 'Picked from the Library; shown as a checklist',
        },
        migrateHeading: {
          type: textstring,
          name: 'Migration heading',
          description: 'The panel beside the checklist. Leave empty for no panel.',
        },
        migrateBody: { type: richtext, name: 'Migration text' },
      },
    },
    {
      name: 'Developers',
      properties: {
        developersHeading: { type: textstring, name: 'Heading' },
        developersIntro: { type: textarea, name: 'Introduction' },
        developersCtaLabel: {
          type: textstring,
          name: 'Button',
          description: 'Links to the developer page. Leave empty for no button.',
        },
      },
    },
    {
      name: 'Get started',
      properties: {
        closingHeading: { type: textstring, name: 'Heading' },
        closingBody: { type: textarea, name: 'Text' },
      },
    },
    {
      name: 'Site',
      properties: {
        repositoryUrl: {
          type: textstring,
          name: 'Source code link',
          description: 'Where the GitHub links in the header and on every page point',
        },
        installCommand: {
          type: textstring,
          name: 'Install command',
          description: 'The one command shown in the closing call to action',
        },
      },
    },
  ],
})
