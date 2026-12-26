import { LanguageRepository } from '@crombolo/data'
import { removeLanguage } from '@crombolo/schema'
import { MediaFileStore, mediaStoreFor } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { acceptFlag } from '../../support/accept.ts'
import { setupFileEdit } from '../../support/setup-edit.ts'
import { siteDefinitions, withDatabase, withExisting } from '../../support/site-definitions.ts'
import { commitDefinitionEdit, editSpec } from '../../support/type-edit.ts'

/** A language taken out of the site (story 251); refused while anything uses it. */
export default class LanguagesRemove extends BaseCommand {
  static override summary = 'remove a language nothing uses'
  static override description =
    'Refused while pages, Library items, media, dictionary words, host names, schedules or user groups use it, saying how many: removing a language deletes its translations, so there is no forcing it. Earlier versions and the recycle bin count. Refused too for the default language, and one another falls back to.'
  static override examples = ['<%= config.bin %> languages remove de-DE']
  static override args = {
    iso: Args.string({ required: true, description: 'the language code, such as fr-FR' }),
  }
  static override flags = {
    accept: acceptFlag,
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    'no-apply': Flags.boolean({ summary: 'change it, and leave the database as it is' }),
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = editSpec

  async run() {
    const { args, flags } = await this.parse(LanguagesRemove)
    const { config, loaded } = await siteDefinitions()
    const languages = loaded.set.languages
    const result = removeLanguage(languages, args.iso)
    if (!result.ok) throw new CliError('refused', `Nothing was changed: ${result.reason}.`)
    const used = await withExisting(config, (db) => new LanguageRepository(db).usedBy(args.iso))
    if (used)
      throw new CliError('refused', `${args.iso} was not removed. ${used}`, {
        hint: 'Removing a language deletes what is in it. Remove that first, if it is to go.',
      })
    const outcome = await commitDefinitionEdit(
      this,
      {
        config,
        alias: args.iso,
        ...setupFileEdit(config, loaded, { kind: 'languages', languages: result.languages }),
      },
      [`The language ${args.iso} is removed.`],
      flags,
    )
    // A sync adds and updates languages and never deletes one, so this does.
    if (outcome.applied) {
      const left = await withDatabase(config, async (db) =>
        new LanguageRepository(db).delete(
          args.iso,
          new MediaFileStore(await mediaStoreFor(config)),
        ),
      )
      // Used in the moment between: gone from the file, and still in the database.
      if (typeof left === 'object') throw new CliError('refused', left.refused)
    }
    return outcome
  }
}
