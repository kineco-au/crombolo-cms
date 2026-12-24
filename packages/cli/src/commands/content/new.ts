import { normaliseUuid } from '@crombolo/core'
import { DocumentRepository, NodeRepository, namesTaken, nameTakenWords } from '@crombolo/data'
import { seedKey, segmentOf } from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { findBlueprint, withBlueprints } from '../../support/blueprints.ts'
import { refusePublishThere, workspaceField } from '../../support/in-workspace.ts'
import { libraryInWorkspace, libraryPath, needSection } from '../../support/library.ts'
import { newElement } from '../../support/library-content.ts'
import {
  findPage,
  pageActor,
  pageFlags,
  refusedPage,
  saySaved,
  setsOf,
  withValuesSet,
} from '../../support/pages.ts'

/** A page made from the command line (story 253), as the back office makes one. */
export default class ContentNew extends BaseCommand {
  static override summary =
    'make a page, with its values, under the page its path names; or a Library element'
  static override description = [
    "The path's last part is the new page's name and the rest is where it goes: `/Home/Visit us` makes \"Visit us\" under Home, and `/About` makes one at the top level. The page's type has to be allowed there. Where a page there has the name already, it takes a free one, `Visit us (1)`, and says so.",
    'Values are given in the shorthand content files use: Markdown for rich text, a path for a picked page or media item, JSON for a toggle, a number or a list. The page is a draft until it is published: --publish publishes it too, through any approval its workflow asks for. One made with --workspace goes live when that is published.',
    "--blueprint starts it from a blueprint, a page's values saved as a starting point for new pages of its type: its values and its other languages come with it, and --set changes what it gives. The blueprint's type is the page's, so --type can be left out.",
    'It is made with the key a content file at that path would have, so the same command makes the same page in every environment.',
    '`library:/<folder>/<name>` makes a Library element instead, of an element type the Library offers, in a folder that is already there: `library:/Menus/Footer` makes "Footer" in the Menus folder, and `library:/Footer` at the top of the Library. An element has no view and needs no approval.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content new "/Home/Visit us" --type contentPage --set title="Visit us" --set body="Open every day from **7am**."',
    '<%= config.bin %> content new /About --type contentPage --set-file body=about.md --publish',
    '<%= config.bin %> content new "/Home/Spring sale" --blueprint "Landing page" --set title="Spring sale"',
    '<%= config.bin %> content new "/Home/Spring sale" --type contentPage --workspace "Spring"',
    '<%= config.bin %> content new library:/Menus/Footer --type menu --set alias=footer',
  ]
  static override args = {
    path: Args.string({
      required: true,
      description: "the new page's path, ending in its name; library:/… for a Library element",
    }),
  }
  static override flags = {
    type: Flags.string({
      summary: "the page's content type; a blueprint's, when --blueprint is given",
      helpValue: '<type>',
    }),
    blueprint: Flags.string({
      summary: 'the blueprint it starts from, by name or key',
      helpValue: '<name>',
    }),
    ...pageFlags,
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'non_idempotent',
    cardinality: 'single',
    outputFields: [
      { name: 'key', type: 'string' },
      { name: 'name', type: 'string' },
      { name: 'path', type: 'string' },
      { name: 'changed', type: 'boolean' },
      { name: 'published', type: 'boolean' },
      workspaceField,
    ],
    errors: ['not_found', 'usage', 'refused'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentNew)
    if (libraryPath(args.path) !== undefined) {
      refusePublishThere(flags, true)
      libraryInWorkspace(flags.workspace)
      return newElement(this, args.path, flags)
    }
    needSection(false)
    refusePublishThere(flags)
    const parts = args.path
      .split('/')
      .map((p) => p.trim())
      .filter(Boolean)
    const name = parts.pop()
    if (!name)
      throw new CliError('usage', 'Give the new page a path ending in its name: /Home/Visit us.')
    if (flags.type === undefined && flags.blueprint === undefined)
      throw new CliError('usage', 'Say what kind of page it is: --type, or --blueprint.')
    return withBlueprints(async ({ site, port }) => {
      const workspace = site.workspace?.name ?? null
      const named =
        flags.type === undefined ? undefined : await site.lookup.typeOf('document', flags.type)
      if (flags.type !== undefined && (!named || named.isElement))
        throw new CliError('not_found', `The site has no page type called "${flags.type}".`, {
          hint: '`crombolo types list --kind content` lists them.',
        })
      const blueprint =
        flags.blueprint === undefined
          ? undefined
          : await findBlueprint(port, flags.blueprint, named?.key).catch(async (error) => {
              // Named within the type, a blueprint of another type is not found: say whose it is.
              if (!named || !(error instanceof CliError) || error.kind !== 'not_found') throw error
              return findBlueprint(port, flags.blueprint as string)
            })
      const type =
        named ??
        (blueprint ? await site.lookup.typeByKey('document', blueprint.contentTypeKey) : undefined)
      if (!type || type.isElement)
        throw new CliError('not_found', 'The blueprint is for a page type this site no longer has.')
      if (blueprint && normaliseUuid(blueprint.contentTypeKey) !== normaliseUuid(type.key)) {
        const its = await site.lookup.typeByKey('document', blueprint.contentTypeKey)
        throw new CliError(
          'refused',
          `“${blueprint.name}” is a blueprint for ${its?.name ?? 'another type'}, not ${type.name}.`,
          { hint: '`crombolo content blueprint list --type` lists those of a type.' },
        )
      }
      const start = blueprint ? await port.byKey(blueprint.key) : undefined
      const parent = parts.length > 0 ? await findPage(site, `/${parts.join('/')}`) : null
      // The rule every page made or moved meets, wherever from.
      const misplaced = await site.lookup.repos.document.placementRefusal(
        type.key,
        parent ? parent.doc.key : null,
      )
      if (misplaced)
        throw new CliError('refused', `Nothing was made: ${misplaced}`, {
          hint: `\`crombolo types update ${parent ? parent.type.alias : type.alias} ${parent ? `--allow-child ${type.alias}` : '--at-root'}\` allows it.`,
        })
      const nodes = new NodeRepository(site.db, { workspace: site.workspace?.id })
      const segments = [...parts, name].map(segmentOf)
      const derived = seedKey(`content/${segments.join('/')}`)
      const key = (await nodes.byKey(derived)) ? crypto.randomUUID() : derived
      const editors = await site.lookup.editorsOf('document', type)
      const values = await withValuesSet(
        site,
        { key, type, editors },
        start?.values ?? [],
        setsOf(flags.set, flags['set-file']),
        [],
        flags.culture ?? null,
      )
      const culture = type.variesByCulture ? (flags.culture ?? site.languages[0] ?? null) : null
      // Story 739: beside one of its name it takes a free one, as the back office's does.
      const asked = variantsOf(start?.variants ?? [], culture, name)
      const variants = await new DocumentRepository(site.db, {
        workspace: site.workspace?.id,
      }).freeNamesAt(key, parent?.doc.key ?? null, asked)
      const called = variants[0]?.name ?? name
      const path = `/${[...parts, called].join('/')}`
      const say = (did: string) => {
        this.say(
          `  ${did}  ${path}  (${type.name})${blueprint ? `  from the blueprint "${blueprint.name}"` : ''}`,
        )
        for (const v of values) this.say(`    ${v.alias}${v.culture ? ` (${v.culture})` : ''}`)
        for (const taken of namesTaken(key, asked, variants)) this.say(`  ${nameTakenWords(taken)}`)
      }
      if (flags['dry-run']) {
        say('would make')
        this.say('\nNothing was changed (--dry-run).')
        return { key, name: called, path, changed: false, published: false, workspace }
      }
      const input = {
        key,
        contentTypeKey: type.key,
        parentKey: parent?.doc.key ?? null,
        values,
        variants,
      }
      const actor = pageActor(flags['skip-approval'], flags['without-approval'], flags.reason)
      // Made and published in one step: a page that cannot be published is not left behind.
      const created = flags.publish
        ? await site.operations.createAndPublish(actor, input, null)
        : await site.operations.create(actor, input)
      if (!created.ok) throw refusedPage(created)
      say('made')
      saySaved(this, site.workspace, flags.publish === true)
      return {
        key,
        name: called,
        path,
        changed: true,
        published: flags.publish === true,
        workspace,
      }
    }, flags)
  }
}

/** A new page's names: the path's in its language, and a blueprint's in its others. */
function variantsOf(
  from: ReadonlyArray<{ culture: string | null; segment: string | null; name: string }>,
  culture: string | null,
  name: string,
) {
  if (culture === null) return [{ culture, segment: null, name }]
  const others = from
    .filter((v) => v.culture !== null && v.segment === null)
    .filter((v) => v.culture?.toLowerCase() !== culture.toLowerCase())
    .map((v) => ({ culture: v.culture, segment: null, name: v.name }))
  return [{ culture, segment: null, name }, ...others]
}
