import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'
import { article } from './article.type.ts'

export const sectionPage = pageType({
  name: 'Section',
  description: 'A section of the magazine, holding its articles',
  icon: 'icon-folder',
  get allowChildren() {
    return [article]
  },
  properties: {
    title: { type: textstring, name: 'Title', mandatory: true, siteSearch: 'high' },
    standfirst: {
      type: textarea,
      name: 'Standfirst',
      description: 'What the section covers, in a sentence',
    },
  },
})
