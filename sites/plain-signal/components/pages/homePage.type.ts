import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'
import { contactPage } from './contactPage.type.ts'
import { sectionPage } from './sectionPage.type.ts'
import { siteSettings } from './siteSettings.type.ts'

export const homePage = pageType({
  name: 'Home Page',
  description: 'The front page: the latest articles from every section',
  icon: 'icon-home',
  allowAtRoot: true,
  get allowChildren() {
    return [sectionPage, contactPage, siteSettings]
  },
  properties: {
    title: { type: textstring, name: 'Title', mandatory: true, siteSearch: 'high' },
    strapline: { type: textstring, name: 'Strapline', description: 'The line under the masthead' },
    introduction: { type: textarea, name: 'Introduction' },
  },
})
