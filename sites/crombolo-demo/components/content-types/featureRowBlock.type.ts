import { blockType, imageMediaPicker, richtext, textstring } from '@crombolo/crombolo/schema'
import { featureStage } from '../data-types/featureStage.type.ts'
import { linkPicker } from '../data-types/linkPicker.type.ts'
import { linksPicker } from '../data-types/linksPicker.type.ts'

export const featureRowBlock = blockType({
  name: 'Feature Row',
  description: 'Words on one side, an image on the other',
  icon: 'icon-split-alt',
  tabs: [
    {
      name: 'Content',
      properties: {
        heading: { type: textstring, name: 'Heading', mandatory: true },
        text: { type: richtext, name: 'Text' },
        image: { type: imageMediaPicker, name: 'Image' },
        link: { type: linkPicker, name: 'Link' },
        stage: {
          type: featureStage,
          name: 'Stage',
          description: "Lists the stage's features under the text",
        },
        links: {
          type: linksPicker,
          name: 'Links',
          description: 'Listed under the text, where it has no stage',
        },
      },
    },
  ],
})
