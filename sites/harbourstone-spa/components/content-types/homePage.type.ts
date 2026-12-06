import {
  imageMediaPicker,
  pageType,
  richtext,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { highlightBlocks } from '../../schema/data-types/highlightBlocks.type.ts'
import { comparisonPage } from './comparisonPage.type.ts'
import { contactPage } from './contactPage.type.ts'
import { contentPage } from './contentPage.type.ts'
import { loginPage } from './loginPage.type.ts'
import { searchPage } from './searchPage.type.ts'
import { siteSettings } from './siteSettings.type.ts'
import { whiskyList } from './whiskyList.type.ts'

export const homePage = pageType({
  name: 'Home Page',
  description: "The site's landing page",
  icon: 'icon-home',
  allowAtRoot: true,
  get allowChildren() {
    return [
      contentPage,
      whiskyList,
      comparisonPage,
      contactPage,
      searchPage,
      loginPage,
      siteSettings,
    ]
  },
  tabs: [
    {
      name: 'Hero',
      properties: {
        eyebrow: {
          type: textstring,
          name: 'Eyebrow',
          description: 'The small line above the heading',
          siteSearch: 'low',
        },
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
          siteSearch: 'high',
        },
        strapline: { type: textarea, name: 'Strapline', description: 'One line under the heading' },
        heroImage: { type: imageMediaPicker, name: 'Hero image' },
        heroCtaLabel: {
          type: textstring,
          name: 'Hero button',
          description: 'Links to the range. Leave empty for no button.',
          siteSearch: false,
        },
      },
    },
    {
      name: 'House style',
      properties: {
        styleEyebrow: { type: textstring, name: 'Eyebrow' },
        styleHeading: { type: textstring, name: 'Heading' },
        styleIntro: { type: richtext, name: 'Introduction' },
        stats: {
          type: highlightBlocks,
          name: 'Figures',
          description: 'Shown as a grid under the introduction',
        },
        styleImage: { type: imageMediaPicker, name: 'Image' },
      },
    },
    {
      name: 'Range',
      properties: {
        rangeEyebrow: { type: textstring, name: 'Eyebrow' },
        rangeHeading: { type: textstring, name: 'Heading' },
        rangeCtaLabel: {
          type: textstring,
          name: 'Button',
          description: 'Links to the range. Leave empty for no button.',
          siteSearch: false,
        },
      },
    },
  ],
})
