import { LanguageRepository } from '@crombolo/data'
import { removeLanguage } from '@crombolo/schema'
import { MediaFileStore, mediaStoreFor } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { acceptFlag } from '../../support/accept.ts'
import { setupFileEdit } from '../../support/setup-edit.ts'
import {
  mediaIn,
  pagesIn,
  siteDefinitions,
  withDatabase,
  withExisting,
} from '../../support/site-definitions.ts'
import { commitDefinitionEdit, editSpec } from '../../support/type-edit.ts'

/** A language taken out of the site (story 251); refused while content varies by it. */
export default class LanguagesRemove extends BaseCommand {
  static override summary = 'remove a language no content is written in'
  static override description =
    'Refused while any page has a version in it, or any media item is in it, saying how many: removing a language deletes its translations, so there is no forcing it. Refused too for the default language, and one another falls back to.'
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
    const pages = (await withExisting(config, (db) => pagesIn(db, args.iso))) ?? 0
    if (pages > 0)
      throw new CliError(
        'refused',
        `${args.iso} was not removed: ${pages} page(s) have a version in it.`,
        {
          hint: 'Removing a language deletes its translations. Remove those versions first, if they are to go.',
        },
      )
    const media = (await withExisting(config, (db) => mediaIn(db, args.iso))) ?? 0
    if (media > 0)
      throw new CliError(
        'refused',
        `${args.iso} was not removed: ${media} media item(s) are in it.`,
        {
          hint: 'Removing a language deletes their names and files in it. Remove those first, if they are to go.',
        },
      )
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
    if (outcome.applied)
      await withDatabase(config, async (db) =>
        new LanguageRepository(db).delete(
          args.iso,
          new MediaFileStore(await mediaStoreFor(config)),
        ),
      )
    return outcome
  }
}
