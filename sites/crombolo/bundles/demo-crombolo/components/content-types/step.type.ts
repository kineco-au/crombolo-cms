import { blockType, textarea, textstring } from '@crombolo/crombolo/schema'

export const step = blockType({
  name: 'Step',
  description: 'One step in a set of instructions, with an optional command to run',
  icon: 'icon-terminal',
  allowInLibrary: true,
  properties: {
    heading: { type: textstring, name: 'Heading', mandatory: true },
    detail: { type: textarea, name: 'Detail' },
    command: {
      type: textarea,
      name: 'Command',
      description: 'Shown as code, ready to copy. Leave empty for a step with nothing to run.',
    },
  },
})
