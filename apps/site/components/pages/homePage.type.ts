import { pageType, richtext, seoFields, textstring } from '@crombolo/crombolo/schema'
import { quotePicker } from '../../schema/data-types/quotePicker.type.ts'
import { contentPage } from './contentPage.type.ts'

export const homePage = pageType({
  key: 'bf568bcf-9e04-4ef2-ba37-e582717178e3',
  name: 'Home Page',
  description: "The site's landing page",
  icon: 'icon-home',
  allowAtRoot: true,
  compositions: [seoFields],
  get allowChildren() {
    return [homePage, contentPage]
  },
  tabs: [
    {
      name: 'Content',
      properties: {
        title: {
          key: '7e5580ae-5b74-435e-9d9b-cda09d879bd5',
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
        },
        bodyText: { key: 'a538fcb5-596a-4a11-b302-68655b49e014', type: richtext, name: 'Body' },
        quotes: {
          key: '1c9d83fe-47a0-4b62-95e1-7f04d2b6a538',
          type: quotePicker,
          name: 'Quotes',
          description: 'Pull quotes from the Library',
        },
      },
    },
  ],
})
