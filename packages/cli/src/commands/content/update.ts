import { needChange } from '@crombolo/server/content-commands'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { contentSite } from '../../support/content-site.ts'
import { workspaceField } from '../../support/in-workspace.ts'
import { draftNote, libraryPath, needSection, refersToLibrary } from '../../support/library.ts'
import {
  type PublishingDone,
  pageInMain,
  publishedToMainField,
  refuseLibraryToMain,
  toMainFlags,
  withMergeAtOnce,
} from '../../support/merge-at-once.ts'
import {
  culturesField,
  inLanguages,
  pageFlags,
  pagePath,
  publishFlag,
  sayNamed,
  saySaved,
  setsOf,
  withPages,
} from '../../support/pages.ts'
import type { Io } from '../../support/site.ts'

/** A page's values and name changed from the command line (story 253). */
export default class ContentUpdate extends BaseCommand {
  static override summary = "change a page's or a Library element's values or its name"
  static override description = [
    'Saved as a draft, as the back office’s Save is: what is published stays until the page is published again, which --publish does.',
    '--culture changes one language and leaves the others as they are; with --publish, only that one is published. Without it --publish publishes every language the page has.',
    'Values are given in the shorthand content files use. A value its property cannot take is refused with the reason, and nothing is saved.',
    '--workspace changes it in an open workspace, and the site stays as it is until that is published. The page goes live with it, so --publish is not for one there.',
    '--to-main, where Main takes changes only from a workspace, makes the change in a workspace named after the page and publishes that at once; refused, writing nothing, where a workflow covers it or you may not publish it.',
    'A Library element is named `library:/<folder>/<name>`, or by its key; a Library folder takes --name alone.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content update "/Home/Visit us" --set title="Find us" --publish',
    '<%= config.bin %> content update /Home --set-file body=home.md --unset intro',
    '<%= config.bin %> content update /Home --culture fr-FR --name Accueil --set title=Bienvenue',
    '<%= config.bin %> content update /Home --set title="Spring sale" --workspace "Spring"',
    '<%= config.bin %> content update library:/Menus/Footer --set alias=footer --publish',
    '<%= config.bin %> content update "/Home/Visit us" --set title="Find us" --publish --to-main',
  ]
  static override args = {
    page: Args.string({
      required: true,
      description: 'the page: a path or a uuid; library:/… for a Library item',
    }),
  }
  static override flags = {
    ...pageFlags,
    publish: publishFlag,
    unset: Flags.string({ summary: 'take a value away', helpValue: '<property>', multiple: true }),
    name: Flags.string({ summary: "the page's name", helpValue: '<name>' }),
    ...toMainFlags,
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
      { name: 'published', type: 'boolean' },
      culturesField,
      workspaceField,
      publishedToMainField,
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
      publish: flags.publish,
      dryRun: flags['dry-run'],
    }
    const site = await contentSite(this, flags)
    const say = (io: Io, did: string, path: string) => {
      io.say(`  ${did}  ${path}`)
      for (const [alias] of input.sets) io.say(`    ${alias}`)
      for (const alias of flags.unset ?? []) io.say(`    no ${alias}`)
      if (flags.name !== undefined) io.say(`    named "${flags.name}"`)
    }
    const update = async (io: Io, into: string | undefined) => {
      const done = await site.in(into).updateContent(input)
      if (done.folder)
        io.say(`  ${done.changed ? 'renamed' : 'would rename'}  ${done.was}  to "${flags.name}"`)
      else say(io, done.changed ? 'saved' : 'would save', done.was)
      sayNamed(io, done.named)
      if (!done.changed) io.say('\nNothing was changed (--dry-run).')
      else if (!done.library) saySaved(io, done.workspace, done.published, done.cultures)
      else if (!done.folder)
        io.say(done.published ? `  published${inLanguages(done.cultures)}` : draftNote(done.path))
      const { key, path, name, changed, published, cultures = [], workspace } = done
      return {
        library: done.library,
        updated: {
          key,
          path,
          ...(name === undefined ? {} : { name }),
          changed,
          published,
          cultures,
        },
        workspace,
      }
    }
    if (!flags['to-main']) {
      const { library, updated, workspace } = await update(this, flags.workspace)
      return library ? updated : { ...updated, workspace, publishedToMain: null }
    }
    needChange(input)
    site.hosted?.needs('content-changes')
    if (site.hosted ? libraryPath(args.page) !== undefined : await refersToLibrary(args.page))
      refuseLibraryToMain(true)
    needSection(false)
    return withMergeAtOnce(
      this,
      site,
      flags,
      async (io, into) => {
        const { updated, workspace } = await update(io, into)
        return { ...updated, workspace }
      },
      // Story 785: what is set is read here and the site does the rest in one request.
      async () => {
        const planned = await site.in(undefined).plannedUpdate(input)
        const { key, path, values, variants } = planned
        // A site from before story 862 does not say, and publishes the language it is asked to.
        const publishes = planned.publishes ?? (flags.culture ? [flags.culture] : [])
        const cultures = flags.publish ? publishes : []
        return {
          action: flags.publish ? ('publish' as const) : ('save-draft' as const),
          body: {
            page: key,
            values: { values, variants },
            ...(flags.publish && flags.culture !== undefined ? { cultures } : {}),
          },
          would: (io: Io) => {
            say(io, 'would save', path)
            io.say('\nNothing was changed (--dry-run).')
            return {
              key,
              path,
              ...(flags.name === undefined ? {} : { name: flags.name }),
              changed: false,
              published: false,
              cultures: [],
              workspace: null,
            }
          },
          done: async (io: Io, answer: PublishingDone) => {
            say(io, 'saved', path)
            for (const warning of answer.warnings) io.say(`  ${warning}`)
            saySaved(io, null, flags.publish === true, cultures)
            return {
              key,
              path:
                flags.name === undefined
                  ? path
                  : site.hosted
                    ? ((await pageInMain(site, key)).path ?? path)
                    : await withPages((main) => pagePath(main, key), { reading: true }),
              ...(flags.name === undefined ? {} : { name: flags.name }),
              changed: true,
              published: flags.publish === true,
              cultures,
              workspace: answer.workspace?.name ?? null,
            }
          },
        }
      },
    )
  }
}
