import { pageType, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'
import { pageBlocks } from '../../schema/data-types/pageBlocks.type.ts'
import { blogList } from './blogList.type.ts'
import { contactPage } from './contactPage.type.ts'
import { contentPage } from './contentPage.type.ts'
import { featureList } from './featureList.type.ts'
import { landingPage } from './landingPage.type.ts'
import { searchPage } from './searchPage.type.ts'
import { siteSettings } from './siteSettings.type.ts'

export const homePage = pageType({
  name: 'Home Page',
  description: 'The landing page, built from blocks',
  icon: 'icon-home',
  allowAtRoot: true,
  variesByCulture: true,
  compositions: [seoFields],
  get allowChildren() {
    return [featureList, landingPage, blogList, contentPage, contactPage, searchPage, siteSettings]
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
          name: 'Description',
          description: 'A sentence for search engines and sharing',
          variesByCulture: true,
        },
        blocks: {
          type: pageBlocks,
          name: 'Blocks',
          description:
            'Hero, feature rows, quotes and calls to action, in the order they should appear',
          variesByCulture: true,
        },
      },
    },
  ],
})
