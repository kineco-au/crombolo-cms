import {
  datePicker,
  imageMediaPicker,
  pageType,
  richtext,
  tags,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'

// Every article is approved before it is published: components/workflows/
// articleApproval.ts covers this type.
export const article = pageType({
  name: 'Article',
  description: 'A story: headline, image with its credit, the piece and its sources',
  icon: 'icon-newspaper',
  tabs: [
    {
      name: 'Story',
      properties: {
        title: { type: textstring, name: 'Headline', mandatory: true, siteSearch: 'high' },
        standfirst: {
          type: textarea,
          name: 'Standfirst',
          description: 'The paragraph under the headline: what happened, in plain words',
          mandatory: true,
        },
        byline: { type: textstring, name: 'Byline' },
        publishedOn: { type: datePicker, name: 'Date' },
        bodyText: { type: richtext, name: 'Story', mandatory: true },
        whyItMatters: {
          type: textarea,
          name: 'Why it matters',
          description: 'One short paragraph for a reader in a hurry',
        },
      },
    },
    {
      name: 'Image',
      properties: {
        heroImage: { type: imageMediaPicker, name: 'Image' },
        imageCaption: { type: textstring, name: 'Caption' },
        imageCredit: {
          type: textstring,
          name: 'Credit',
          description: 'Who made the image, and its licence: as CREDITS.md records it',
        },
      },
    },
    {
      name: 'Sources',
      properties: {
        sources: {
          type: richtext,
          name: 'Sources',
          description: 'The research and announcements the story rests on',
        },
        topics: { type: tags, name: 'Topics' },
      },
    },
  ],
})
