import { blockType, textstring } from '@crombolo/crombolo/schema'

// An element type: content with no URL of its own, created in the Library and
// pointed at from a page. `is-element` makes it one; `allow-in-library` is what
// puts it in the Library's Create dialog, and Umbraco requires both.
export const quote = blockType({
  key: '3f2a9c17-6d84-4b0e-9a55-1c7e2d40b8f3',
  name: 'Quote',
  description: 'A pull quote, reusable across pages',
  icon: 'icon-quote',
  allowInLibrary: true,
  properties: {
    body: {
      key: '8c41e0d2-73b5-4f19-a6c8-5b2d9e17f604',
      type: textstring,
      name: 'Quote',
      mandatory: true,
    },
    attribution: {
      key: 'd5b7a930-2e64-4c81-bf37-9a0c86e5d214',
      type: textstring,
      name: 'Attribution',
      description: 'Who said it',
    },
  },
})
