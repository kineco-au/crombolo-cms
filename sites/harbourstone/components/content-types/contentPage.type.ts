import {
  imageMediaPicker,
  pageType,
  richtext,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { highlightBlocks } from '../../schema/data-types/highlightBlocks.type.ts'

export const contentPage = pageType({
  name: 'Content Page',
  description: 'A page of prose with an image section and a band of highlights',
  get allowChildren() {
    return [contentPage]
  },
  tabs: [
    {
      name: 'Header',
      properties: {
        eyebrow: {
          type: textstring,
          name: 'Eyebrow',
          description: 'The small line above the heading',
          siteSearch: 'low',
        },
        title: { type: textstring, name: 'Title', mandatory: true, siteSearch: 'high' },
        standfirst: {
          type: textarea,
          name: 'Standfirst',
          description: 'A paragraph under the title',
        },
      },
    },
    {
      name: 'Section',
      properties: {
        heroImage: { type: imageMediaPicker, name: 'Image' },
        sectionEyebrow: { type: textstring, name: 'Eyebrow' },
        sectionHeading: { type: textstring, name: 'Heading' },
        bodyText: { type: richtext, name: 'Body' },
      },
    },
    {
      name: 'Highlights',
      properties: {
        highlightsEyebrow: { type: textstring, name: 'Eyebrow' },
        highlightsHeading: { type: textstring, name: 'Heading' },
        // Blocks of the same element type as the home page's figures. Leave this empty
        // and the whole dark band disappears — see `components/content-types/contentPage.tsx`.
        highlights: { type: highlightBlocks, name: 'Highlights' },
        highlightsImage: { type: imageMediaPicker, name: 'Image' },
      },
    },
  ],
})
