import {
  blockType,
  imageMediaPicker,
  textarea,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'
import { linkPicker } from '../../schema/data-types/linkPicker.type.ts'

export const heroBlock = blockType({
  name: 'Hero',
  description: 'The big opening of a page',
  icon: 'icon-picture',
  tabs: [
    {
      name: 'Content',
      properties: {
        eyebrow: { type: textstring, name: 'Eyebrow' },
        heading: { type: textstring, name: 'Heading', mandatory: true },
        text: { type: textarea, name: 'Text' },
        image: { type: imageMediaPicker, name: 'Image' },
        imageAsItIs: {
          type: trueFalse,
          name: 'Show the image as it is',
          description:
            'For artwork that leaves the left side clear for the text. Left off, a photo is dimmed so the text reads over it',
        },
        primaryLink: { type: linkPicker, name: 'Main button' },
        secondaryLink: { type: linkPicker, name: 'Second button' },
      },
    },
  ],
})
