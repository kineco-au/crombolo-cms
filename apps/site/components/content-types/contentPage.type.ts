import { pageType } from '@crombolo/crombolo/schema'
import { homePage } from './homePage.type.ts'

export const contentPage = pageType({
  key: 'f9563dfc-329c-4ccc-8662-30357588ef93',
  name: 'Content Page',
  compositions: [homePage],
})
