import { blockType, textarea, textstring } from '@crombolo/crombolo/schema'

// An element type: content with no URL of its own, created in the Library and
// pointed at from a page. `is-element` makes it one; `allow-in-library` is what
// puts it in the Library's Create dialog, and Umbraco requires both.
export const tastingNote = blockType({
  name: 'Tasting Note',
  description: 'Nose, palate or finish, reusable across bottlings',
  icon: 'icon-coffee',
  allowInLibrary: true,
  properties: {
    aspect: {
      type: textstring,
      name: 'Aspect',
      description: 'Nose, Palate or Finish',
      mandatory: true,
    },
    note: { type: textarea, name: 'Note', mandatory: true },
  },
})
