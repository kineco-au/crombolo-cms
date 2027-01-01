import { LanguageRepository, type LanguageUse } from '@crombolo/data'
import { removeLanguage } from '@crombolo/schema'
import { MediaFileStore, mediaStoreFor, refuseWhereLocked } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { DELETED, deleteLanguage } from '../../support/language-deletion.ts'
import { profileFlags } from '../../support/remote.ts'
import { setupFileEdit } from '../../support/setup-edit.ts'
import { siteDefinitions, withDatabase, withExisting } from '../../support/site-definitions.ts'
import { commitDefinitionEdit, editSpec } from '../../support/type-edit.ts'

/** A language taken out of the site (story 251), with what it holds once that is accepted (839). */
export default class LanguagesRemove extends BaseCommand {
  static override summary = 'remove a language, and what is in it'
  static override description =
    'One in use is deleted for good with all it holds: its pages, Library items, media and files, dictionary words and host names, earlier versions and the recycle bin among them. It says how many, and only an administrator may go on, with --accept deleted. Refused while a workspace waiting for approval or scheduled has changes in it, for the default language, and for one another falls back to.'
  static override examples = [
    '<%= config.bin %> languages remove de-DE --dry-run',
    '<%= config.bin %> languages remove de-DE --accept deleted',
    '<%= config.bin %> languages remove de-DE --accept deleted --profile production',
  ]
  static override args = {
    iso: Args.string({ required: true, description: 'the language code, such as fr-FR' }),
  }
  static override flags = {
    accept: Flags.string({
      summary:
        'deleted: delete all it holds for good; scheduled: go ahead with a change in the way of a scheduled workspace',
      options: [DELETED, 'scheduled'],
      helpValue: `${DELETED}|scheduled`,
      multiple: true,
      multipleNonGreedy: true,
    }),
    'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
    'no-apply': Flags.boolean({ summary: 'change it, and leave the database as it is' }),
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = 'settings' as const
  static override spec = {
    ...editSpec,
    outputFields: [
      ...editSpec.outputFields,
      {
        name: 'use',
        type: 'object',
        nullable: true,
        description: 'what is deleted with it; null where nothing uses it',
      },
      {
        name: 'heldBy',
        type: 'array',
        items: { type: 'object' },
        description: 'the workspaces that keep it from being deleted yet',
      },
    ],
    errors: [...editSpec.errors, 'auth'],
  } as const

  async run() {
    const { args, flags } = await this.parse(LanguagesRemove)
    const how = {
      accepted: flags.accept?.includes(DELETED) === true,
      dryRun: flags['dry-run'] === true,
    }
    if (flags.profile) {
      if (flags['no-apply'])
        throw new CliError(
          'usage',
          '--no-apply changes the files here, not a site named by --profile.',
        )
      return this.#deleted(args.iso, flags, how)
    }
    const { config, loaded } = await siteDefinitions()
    refuseWhereLocked(config)
    const result = removeLanguage(loaded.set.languages, args.iso)
    if (!result.ok) throw new CliError('refused', `Nothing was changed: ${result.reason}.`)
    const used = await withExisting(config, async (db) => {
      const found = await new LanguageRepository(db).deletion(args.iso)
      return found && (found.heldBy.length > 0 || inUse(found.use))
    })
    if (used) {
      if (flags['no-apply'])
        throw new CliError(
          'refused',
          `${args.iso} is in use, so it is not removed from the files alone.`,
          {
            hint: 'Leave out --no-apply.',
          },
        )
      return this.#deleted(args.iso, flags, how)
    }
    const { accept: _, ...edit } = flags
    const outcome = await commitDefinitionEdit(
      this,
      {
        config,
        alias: args.iso,
        ...setupFileEdit(config, loaded, { kind: 'languages', languages: result.languages }),
      },
      [`The language ${args.iso} is removed.`],
      edit,
    )
    // A sync adds and updates languages and never deletes one, so this does.
    if (outcome.applied) {
      const left = await withDatabase(config, async (db) =>
        new LanguageRepository(db).delete(args.iso, {
          files: new MediaFileStore(await mediaStoreFor(config)),
        }),
      )
      // Used in the moment between: gone from the file, and still in the database.
      if (typeof left === 'object' && 'refused' in left) throw new CliError('refused', left.refused)
    }
    return { ...outcome, use: null, heldBy: [] }
  }

  async #deleted(
    iso: string,
    flags: { profile?: string; env?: string },
    how: { accepted: boolean; dryRun: boolean },
  ) {
    const { deletion, changed } = await deleteLanguage(this, flags, iso, how)
    return {
      type: deletion.isoCode,
      changed,
      applied: changed,
      findings: [],
      schema: null,
      hosted: null,
      use: deletion.inUse ? deletion.use : null,
      heldBy: deletion.heldBy,
    }
  }
}

const inUse = (use: LanguageUse) =>
  Object.values(use).some((held) => (Array.isArray(held) ? held.length > 0 : held > 0))
