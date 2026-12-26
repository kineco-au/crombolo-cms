import { moveBlock } from '@crombolo/server/content-commands'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { askedHere } from '../../../support/asked.ts'
import {
  blockArgs,
  blockFlags,
  blockSpec,
  blocksOf,
  placeFlags,
  sayBlocks,
} from '../../../support/blocks.ts'

/** A block put elsewhere in its list (story 253). */
export default class ContentBlockMove extends BaseCommand {
  static override summary = 'move a block within its list'
  static override description = 'A single block holds one block, so it has nowhere to move.'
  static override examples = [
    '<%= config.bin %> content block move /Home blocks rye --before sourdough',
    '<%= config.bin %> content block move /Home blocks rye --last',
  ]
  static override args = {
    ...blockArgs,
    block: Args.string({ required: true, description: 'the block: its alias or its key' }),
  }
  static override flags = { ...placeFlags, ...blockFlags }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = blockSpec

  async run() {
    const { args, flags } = await this.parse(ContentBlockMove)
    const { before, after, first, last } = flags
    const moved = await moveBlock(askedHere(flags), {
      ...blocksOf(args, flags),
      block: args.block,
      place: { before, after, first, last },
    })
    return sayBlocks(this, moved, args.property, `block "${args.block}" moved`, flags.publish)
  }
}
