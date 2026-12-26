import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { printDictionaryFile, writeDictionaryUdt } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { contentSite } from '../../support/content-site.ts'
import { here } from '../../support/describe.ts'
import { profileFlags } from '../../support/remote.ts'

/**
 * The dictionary stays in the database, because translators work in
 * production where `schema/` is read-only — so this is how a lower environment
 * gets the translations.
 */
export default class DictionaryExport extends BaseCommand {
  static override summary =
    "the dictionary as Umbraco's .udt or a readable .ts, to fill another environment"
  static override flags = {
    out: Flags.string({
      summary: 'the file to write, .ts or .udt',
      helpValue: '<file>',
      required: true,
    }),
    key: Flags.string({
      summary: 'only this item and its children',
      helpValue: '<name|uuid>',
    }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'translation' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'wrote', type: 'string' },
      { name: 'items', type: 'integer' },
    ],
    errors: ['not_found'],
  } as const

  async run() {
    const { flags } = await this.parse(DictionaryExport)
    const [out, wrote] = [resolve(flags.out), here(flags.out)]
    const site = await contentSite(this, flags)
    const { items } = await site.exportDictionary({ item: flags.key })
    await mkdir(join(out, '..'), { recursive: true })
    const readable = out.toLowerCase().endsWith('.ts')
    await writeFile(out, readable ? printDictionaryFile(out, items) : writeDictionaryUdt(items))
    const count = (list: typeof items): number =>
      list.reduce((total, item) => total + 1 + count(item.children), 0)
    this.say(`  wrote    ${wrote}`)
    this.say(`  items    ${count(items)}`)
    return { wrote, items: count(items) }
  }
}
