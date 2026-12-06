import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

// The bottlings side by side, chosen in the browser by an island (story 209;
// harbourstone-next does it in Next.js). Its body is the range itself, so the page holds only
// the words around it.
export const comparisonPage = pageType({
  name: 'Comparison Page',
  description: 'The bottlings side by side, chosen by the visitor',
  icon: 'icon-split-alt',
  tabs: [
    {
      name: 'Header',
      properties: {
        eyebrow: { type: textstring, name: 'Eyebrow', siteSearch: 'low' },
        title: { type: textstring, name: 'Title', mandatory: true, siteSearch: 'high' },
        standfirst: {
          type: textarea,
          name: 'Introduction',
          description: 'A sentence under the heading',
        },
      },
    },
  ],
})
