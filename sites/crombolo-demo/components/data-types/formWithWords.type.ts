import { dataType } from '@crombolo/crombolo/schema'
import { formBlock } from '../content-types/formBlock.type.ts'

export const formWithWords = dataType({
  name: 'Form With Words',
  editor: 'Umbraco.SingleBlock',
  blocks: [{ element: formBlock, label: '{=heading}' }],
})
