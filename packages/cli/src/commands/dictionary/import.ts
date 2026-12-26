import { existsSync } from 'node:fs'
import { dictionaryFormat } from '@crombolo/server/content-commands'
import { Args } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { acceptFlag } from '../../support/accept.ts'
import { changeField } from '../../support/change-field.ts'
import { contentSite } from '../../support/content-site.ts'
import { dryRun } from '../../support/flags.ts'
import { profileFlags } from '../../support/remote.ts'

export default class DictionaryImport extends BaseCommand {
  static override summary = 'apply a .udt or .ts file: items upsert, and none is deleted'
  static override description = [
    'A .ts file is written by hand, as `content/dictionary.ts` is: an object for each item, a string for each translation, an object inside it for each child. Its items are matched by name, and one the file places under another parent moves. It is read, never run.',
    "A .udt file is Umbraco's, and its items are matched by key.",
    'A translation for a language this site has not got is skipped, and said so. A language the file does not name is kept.',
  ].join('\n\n')
  static override examples = ['<%= config.bin %> dictionary import dictionary.ts --dry-run']
  static override args = {
    file: Args.string({ required: true, description: 'the .udt or .ts file' }),
  }
  static override flags = { accept: acceptFlag, 'dry-run': dryRun, ...profileFlags }
  static override audit = {
    category: 'settings',
    action: 'Import',
    entityType: 'DictionaryItem',
  } as const
  static override access = 'site' as const
  static override section = 'translation' as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'imported', type: 'integer' },
      { name: 'skipped', type: 'array', items: { type: 'string' } },
      {
        name: 'created',
        type: 'array',
        items: { type: 'string' },
        description: 'from a .ts file: the items made',
      },
      {
        name: 'updated',
        type: 'array',
        items: { type: 'string' },
        description: 'from a .ts file: the items changed',
      },
      {
        name: 'moved',
        type: 'array',
        items: { type: 'string' },
        description: 'from a .ts file: the items placed under another parent',
      },
      { name: 'changed', type: 'boolean' },
      changeField,
    ],
    errors: ['not_found', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(DictionaryImport)
    const { file } = args
    if (!existsSync(file)) this.fail('not_found', `No file at ${file}.`)
    dictionaryFormat(file)
    const dryRun = flags['dry-run']
    const text = await Bun.file(file).text()
    const site = await contentSite(this, flags)
    this.auditedElsewhere = site.hosted !== undefined
    const { format, unchanged, ...done } = await site.importDictionary({
      file,
      text,
      dryRun,
    })
    const { imported, skipped, created, updated, moved, changed, change = null } = done
    if (format === 'udt') {
      if (dryRun) this.changedNothing = true
      this.say(`  ${dryRun ? 'would import' : 'imported'} ${imported} item(s)`)
    } else {
      this.changedNothing = !changed
      for (const [action, names] of [
        ['create', created],
        ['update', updated],
        ['move', moved],
      ] as const)
        for (const name of names) this.say(`  ${dryRun ? 'would ' : ''}${action}  ${name}`)
      this.say(
        `  ${created.length} new, ${updated.length} changed, ${moved.length} moved, ${unchanged} as they were`,
      )
    }
    // Umbraco's own behaviour, and worth saying out loud rather than dropping translations silently.
    if (skipped.length > 0)
      this.say(`  skipped  translations for ${skipped.join(', ')} — no such language here`)
    return { imported, skipped, created, updated, moved, changed, change }
  }
}
