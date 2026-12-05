import { blockType, textarea, textstring } from '@crombolo/crombolo/schema'

// Reused across both pages: the reasons to switch, the editor checklist and the
// developer toolkit are all a heading and a line under it.
export const feature = blockType({
  name: 'Feature',
  description: 'A short heading and a sentence or two under it',
  icon: 'icon-check',
  allowInLibrary: true,
  properties: {
    heading: { type: textstring, name: 'Heading', mandatory: true },
    detail: { type: textarea, name: 'Detail' },
  },
})
