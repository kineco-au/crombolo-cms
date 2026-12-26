import { updateBlock } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../../base.ts'
import { askedHere } from '../../../support/asked.ts'
import { blockArgs, blockFlags, blockSpec, blocksOf, sayBlocks } from '../../../support/blocks.ts'
import { setsOf } from '../../../support/pages.ts'

/** A block's values, settings or alias changed (story 253). */
export default class ContentBlockUpdate extends BaseCommand {
  static override summary = "change a block's values, its settings or its alias"
  static override examples = [
    '<%= config.bin %> content block update /Home blocks sourdough --set heading="Sourdough loaf"',
    '<%= config.bin %> content block update /Home blocks 3f1c…e2 --alias rye',
  ]
  static override args = {
    ...blockArgs,
    block: Args.string({ required: true, description: 'the block: its alias or its key' }),
  }
  static override flags = {
    set: Flags.string({
      summary: 'a value of the block',
      helpValue: '<property>=<value>',
      multiple: true,
    }),
    unset: Flags.string({ summary: 'take a value away', helpValue: '<property>', multiple: true }),
    'settings-set': Flags.string({
      summary: "a value of the block's settings",
      helpValue: '<property>=<value>',
      multiple: true,
    }),
    alias: Flags.string({ summary: 'its alias; "" for none', helpValue: '<alias>' }),
    ...blockFlags,
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = blockSpec

  async run() {
    const { args, flags } = await this.parse(ContentBlockUpdate)
    const updated = await updateBlock(askedHere(flags), {
      ...blocksOf(args, flags),
      block: args.block,
      alias: flags.alias,
      sets: setsOf(flags.set),
      unset: flags.unset,
      settings: setsOf(flags['settings-set']),
    })
    return sayBlocks(this, updated, args.property, `block "${args.block}"`, flags.publish)
  }
}
