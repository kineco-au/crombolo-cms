import { addBlock } from '@crombolo/server/content-commands'
import { Flags } from '@oclif/core'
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
import { setsOf } from '../../../support/pages.ts'

/** A block added to a page's block list (story 253). */
export default class ContentBlockAdd extends BaseCommand {
  static override summary = "add a block to a page's block list"
  static override description = [
    'The block goes last unless --before, --after or --first says where. Give it an --alias to name it by later; otherwise it is named by the key this prints.',
    'A single block holds one: the new block replaces the one there.',
    'Saved as a draft; --publish publishes the page too.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content block add /Home blocks --type highlight --alias sourdough --set heading=Sourdough --set detail="Three days from starter to loaf."',
    '<%= config.bin %> content block add /Home blocks --type highlight --set heading=Rye --after sourdough',
  ]
  static override args = blockArgs
  static override flags = {
    type: Flags.string({
      required: true,
      summary: "the block's element type",
      helpValue: '<type>',
    }),
    alias: Flags.string({ summary: 'a name to pick the block out by', helpValue: '<alias>' }),
    set: Flags.string({
      summary: 'a value of the block',
      helpValue: '<property>=<value>',
      multiple: true,
    }),
    'settings-set': Flags.string({
      summary: "a value of the block's settings",
      helpValue: '<property>=<value>',
      multiple: true,
    }),
    ...placeFlags,
    ...blockFlags,
  }
  static override access = 'site' as const
  static override section = 'site' as const
  static override spec = { ...blockSpec, effects: 'non_idempotent' } as const

  async run() {
    const { args, flags } = await this.parse(ContentBlockAdd)
    const { before, after, first, last } = flags
    const added = await addBlock(askedHere(flags), {
      ...blocksOf(args, flags),
      type: flags.type,
      alias: flags.alias,
      sets: setsOf(flags.set),
      settings: setsOf(flags['settings-set']),
      place: { before, after, first, last },
    })
    const { key, alias } = added.block
    const said = `a ${added.type} block${alias ? ` "${alias}"` : ''}`
    const result = sayBlocks(this, added, args.property, said, flags.publish)
    this.say(`  key      ${key}`)
    return { ...result, block: added.block }
  }
}
