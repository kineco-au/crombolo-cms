import { SHARED_FOLDERS } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { contentSite } from '../../support/content-site.ts'
import { goneFlags } from '../../support/gone-flags.ts'
import { workspaceField } from '../../support/in-workspace.ts'
import { pageFlags, sayNamed, saySaved, setsOf } from '../../support/pages.ts'

/** A page's values and name changed from the command line (story 253). */
export default class ContentUpdate extends BaseCommand {
  static override summary = "change a page's or a Library element's values or its name"
  static override description = [
    'It goes live when its workspace is published: `crombolo workspace publish`. A page that is down stays down, unless `content publish` or `content bring-back` says otherwise.',
    '--culture changes one language and leaves the others as they are.',
    'Values are given in the shorthand content files use. A value its property cannot take is refused with the reason, and nothing is saved.',
    'A Library element is named `library:/<folder>/<name>`, or by its key; a Library folder takes --name alone.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content update "/Home/Visit us" --set title="Find us" --workspace "Spring"',
    '<%= config.bin %> content update /Home --set-file body=home.md --unset intro --workspace "Spring"',
    '<%= config.bin %> content update /Home --culture fr-FR --name Accueil --set title=Bienvenue --workspace "Spring"',
    '<%= config.bin %> content update library:/Menus/Footer --set alias=footer --workspace "Spring"',
  ]
  static override args = {
    page: Args.string({
      required: true,
      description: 'the page: a path or a uuid; library:/… for a Library item',
    }),
  }
  static override flags = {
    ...pageFlags,
    unset: Flags.string({ summary: 'take a value away', helpValue: '<property>', multiple: true }),
    name: Flags.string({ summary: "the page's name", helpValue: '<name>' }),
    ...goneFlags('to-main'),
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'path', type: 'string' },
      {
        name: 'name',
        type: 'string',
        nullable: true,
        description: 'the name it was given, with --name',
      },
      { name: 'changed', type: 'boolean' },
      workspaceField,
    ],
    errors: ['not_found', 'usage', 'refused', 'conflict'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentUpdate)
    const input = {
      ref: args.page,
      sets: setsOf(flags.set, flags['set-file']),
      unset: flags.unset,
      name: flags.name,
      culture: flags.culture,
      dryRun: flags['dry-run'],
    }
    const done = await (await contentSite(this, flags)).updateContent(input)
    const { key, path, name, changed, library, folder, workspace } = done
    if (folder)
      this.say(`  ${changed ? 'renamed' : 'would rename'}  ${done.was}  to "${flags.name}"`)
    else {
      this.say(`  ${changed ? 'saved' : 'would save'}  ${done.was}`)
      for (const [alias] of input.sets) this.say(`    ${alias}`)
      for (const alias of flags.unset ?? []) this.say(`    no ${alias}`)
      if (flags.name !== undefined) this.say(`    named "${flags.name}"`)
    }
    sayNamed(this, done.named)
    if (!changed) this.say('\nNothing was changed (--dry-run).')
    else if (library && folder) this.say(`\n${SHARED_FOLDERS}`)
    else saySaved(this, workspace)
    return { key, path, ...(name === undefined ? {} : { name }), changed, workspace }
  }
}
