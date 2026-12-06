import { blockType, textarea, textstring } from '@crombolo/crombolo/schema'

// A second element type, and the point of it is reuse: the home page holds four
// of these as blocks, the figures beside the house style, and the About page four
// more, the decisions that set it. Same type, two content types, no second shape
// to maintain. Each block renders with `components/content-types/highlight.tsx`.
export const highlight = blockType({
  name: 'Highlight',
  description: 'A short heading and a line under it, reusable across pages',
  icon: 'icon-list',
  properties: {
    heading: {
      type: textstring,
      name: 'Heading',
      description: 'A year, a number, or a single word',
      mandatory: true,
    },
    detail: { type: textarea, name: 'Detail', mandatory: true },
  },
})
