import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { refusePublishThere, workspaceField } from '../../support/in-workspace.ts'
import { libraryInWorkspace, needSection, refersToLibrary } from '../../support/library.ts'
import { updateElement } from '../../support/library-content.ts'
import {
  type PublishingDone,
  publishedToMainField,
  refuseLibraryToMain,
  toMainFlags,
  withMergeAtOnce,
} from '../../support/merge-at-once.ts'
import {
  findPage,
  type PageSite,
  pageFlags,
  pagePath,
  savePage,
  saySaved,
  setsOf,
  withPages,
  withValuesSet,
} from '../../support/pages.ts'
import type { Io } from '../../support/site.ts'

/** A page's values and name changed from the command line (story 253). */
export default class ContentUpdate extends BaseCommand {
  static override summary = "change a page's or a Library element's values or its name"
  static override description = [
    'Saved as a draft, as the back office’s Save is: what is published stays until the page is published again, which --publish does.',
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
      workspaceField,
      publishedToMainField,
    ],
    errors: ['not_found', 'usage', 'refused', 'conflict'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentUpdate)
    const sets = setsOf(flags.set, flags['set-file'])
    if (sets.length === 0 && !flags.unset?.length && flags.name === undefined && !flags.publish)
      throw new CliError('usage', 'Say what to change: --set, --unset, --name or --publish.')
    if (await refersToLibrary(args.page)) {
      refusePublishThere(flags, true)
      refuseLibraryToMain(flags['to-main'])
      libraryInWorkspace(flags.workspace)
      return updateElement(this, args.page, flags)
    }
    needSection(false)
    refusePublishThere(flags)
    /** The page and what it becomes, checked as the place it is in reads them. */
    const planned = async (site: PageSite) => {
      const page = await findPage(site, args.page)
      const { doc, type } = page
      const values = await withValuesSet(
        site,
        { key: doc.key, type, editors: page.editors },
        doc.values,
        sets,
        flags.unset ?? [],
        flags.culture ?? null,
      )
      const culture = type.variesByCulture ? (flags.culture ?? site.languages[0] ?? null) : null
      if (flags.culture && !type.variesByCulture)
        throw new CliError(
          'refused',
          `Nothing was changed: "${type.name}" pages are the same in every language.`,
        )
      const variants = doc.variants.map(({ culture, segment, name }) => ({
        culture,
        segment,
        name,
      }))
      if (flags.name !== undefined) {
        const at = variants.findIndex((v) => v.culture === culture && v.segment === null)
        if (at >= 0) variants[at] = { culture, segment: null, name: flags.name }
        else variants.push({ culture, segment: null, name: flags.name })
      }
      if (
        flags.culture &&
        flags.name === undefined &&
        sets.length > 0 &&
        !variants.some((v) => v.culture?.toLowerCase() === flags.culture?.toLowerCase())
      )
        throw new CliError(
          'refused',
          `Nothing was changed: ${page.path} has no ${flags.culture} version yet.`,
          { hint: 'Give it a name in that language with --name.' },
        )
      const say = (io: Io, did: string) => {
        io.say(`  ${did}  ${page.path}`)
        for (const [alias] of sets) io.say(`    ${alias}`)
        for (const alias of flags.unset ?? []) io.say(`    no ${alias}`)
        if (flags.name !== undefined) io.say(`    named "${flags.name}"`)
      }
      return { page, doc, values, variants, culture, say }
    }
    return withMergeAtOnce(
      this,
      flags,
      (io, into) =>
        withPages(
          async (site) => {
            const workspace = site.workspace?.name ?? null
            const { page, doc, values, variants, culture, say } = await planned(site)
            if (flags['dry-run']) {
              say(io, 'would save')
              io.say('\nNothing was changed (--dry-run).')
              return { key: doc.key, path: page.path, changed: false, published: false, workspace }
            }
            const named = await savePage(
              io,
              site,
              doc.key,
              {
                key: doc.key,
                contentTypeKey: doc.contentTypeKey,
                parentKey: doc.parentKey,
                values,
                variants,
              },
              flags,
              () => say(io, 'saved'),
            )
            return {
              key: doc.key,
              path: flags.name === undefined ? page.path : await pagePath(site, doc.key),
              ...(flags.name === undefined
                ? {}
                : { name: named.find((n) => n.culture === culture)?.name ?? flags.name }),
              changed: true,
              published: flags.publish === true,
              workspace,
            }
          },
          { ...flags, workspace: into },
        ),
      // Story 785: with --to-main, what is set is read here and the site does the rest in one request.
      () =>
        withPages(
          async (site) => {
            const { page, doc, values, variants, say } = await planned(site)
            return {
              action: flags.publish ? ('publish' as const) : ('save-draft' as const),
              body: { page: doc.key, values: { values, variants } },
              done: async (io: Io, answer: PublishingDone) => {
                say(io, 'saved')
                for (const warning of answer.warnings) io.say(`  ${warning}`)
                saySaved(io, undefined, flags.publish === true)
                return {
                  key: doc.key,
                  path:
                    flags.name === undefined
                      ? page.path
                      : await withPages((main) => pagePath(main, doc.key), { reading: true }),
                  ...(flags.name === undefined ? {} : { name: flags.name }),
                  changed: true,
                  published: flags.publish === true,
                  workspace: answer.workspace?.name ?? null,
                }
              },
            }
          },
          { reading: true },
        ),
    )
  }
}
