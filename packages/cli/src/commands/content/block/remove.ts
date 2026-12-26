import { removeBlock } from '@crombolo/server/content-commands'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { askedHere } from '../../../support/asked.ts'
import { blockArgs, blockFlags, blockSpec, blocksOf, sayBlocks } from '../../../support/blocks.ts'

/** A block taken off a page (story 253). */
export default class ContentBlockRemove extends BaseCommand {
  static override summary = "take a block off a page's block list"
  static override examples = ['<%= config.bin %> content block remove /Home blocks rye']
  static override args = {
    ...blockArgs,
    block: Args.string({ required: true, description: 'the block: its alias or its key' }),
  }
  static override flags = blockFlags
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = blockSpec

  async run() {
    const { args, flags } = await this.parse(ContentBlockRemove)
    const removed = await removeBlock(askedHere(flags), {
      ...blocksOf(args, flags),
      block: args.block,
    })
    return sayBlocks(this, removed, args.property, `block "${args.block}" taken off`, flags.publish)
  }
}
