import {
  pageShown,
  type ReferencePage,
  referencesTo,
  type ShownPage,
  usedByWords,
} from '@crombolo/server'
import { Args, Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { hostedOrHere } from '../../profiles/choose.ts'
import { signedInPerson } from '../../support/acting.ts'
import { laterPlace } from '../../support/hosted-workspace.ts'
import { workspaceFlag } from '../../support/in-workspace.ts'
import { libraryPath, needSection, refersToLibrary } from '../../support/library.ts'
import { showLibraryItem } from '../../support/library-content.ts'
import { namedOf, referenceLines, showingWords } from '../../support/media-library.ts'
import { findPage, sayValues, withPages } from '../../support/pages.ts'
import { connectSite, needEnvironment, profileFlags } from '../../support/remote.ts'

const STATES: Record<string, string> = {
  Draft: 'a draft',
  Published: 'published',
  PublishedPendingChanges: 'published, with changes not published yet',
  NotCreated: 'not made in this language',
}

// A hosted site before story 591 gives no schedule.
type Shown = Omit<ShownPage, 'schedule'> & {
  schedule?: ShownPage['schedule']
  references?: ReferencePage
  workspace?: string | null
}

/** One page, its values in the shorthand content files use and its blocks (story 253). */
export default class ContentShow extends BaseCommand {
  static override summary = 'one page or Library item: its type, state, values and blocks'
  static override description = [
    'Values are shown in the shorthand `content new` and `content update` take, and each block with its type, alias and key, which `content block` names it by.',
    'A scheduled page lists when each language goes live and comes down; `content unschedule` clears it.',
    '--references lists what uses the page: other pages, the Library and media that link to it or pick it. What you may not open is counted and not named.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content show "/Home/Visit us"',
    '<%= config.bin %> content show "/Home/Visit us" --references --profile production',
    '<%= config.bin %> content show library:/Menus/Footer',
  ]
  static override args = {
    page: Args.string({
      required: true,
      description: 'the page: a path or a uuid; library:/… for a Library item',
    }),
  }
  static override flags = {
    references: Flags.boolean({ summary: 'list what uses the page' }),
    skip: Flags.integer({ summary: 'with --references: how many to skip', min: 0, default: 0 }),
    take: Flags.integer({
      summary: 'with --references: how many to show',
      min: 1,
      max: 100,
      default: 25,
    }),
    workspace: workspaceFlag,
    ...profileFlags,
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    stdoutSchema: {},
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { args, flags } = await this.parse(ContentShow)
    const hosted = hostedOrHere(flags)
    const isMain = flags.workspace === undefined || flags.workspace.toLowerCase() === 'main'
    if (!isMain && flags.references)
      throw new CliError('usage', '--references lists what the site holds, not a workspace.')
    const paging = { skip: flags.skip, take: flags.take }
    let page: Shown
    if (hosted) {
      if (libraryPath(args.page) !== undefined)
        throw new CliError(
          'refused',
          'The Library is shown on this site’s own database only: leave out --profile.',
        )
      const { discovery, client, environment } = await connectSite(hosted)
      if (!discovery.capabilities?.includes('content-show'))
        throw new CliError('refused', 'This site needs a newer crombolo to show its pages.', {
          hint: `${discovery.name} has to be upgraded first.`,
        })
      const env = needEnvironment(environment, discovery)
      const asked = flags.references
        ? `?references=true&skip=${paging.skip}&take=${paging.take}`
        : ''
      const place = await laterPlace(
        discovery,
        (path) => client.json(`environments/${env}/${path}`),
        flags.workspace,
        { reading: true },
      )
      page = await client.json<Shown>(
        `environments/${env}/content-items/${encodeURIComponent(args.page)}${asked}`,
        { headers: place },
      )
    } else {
      if (await refersToLibrary(args.page, flags.workspace)) {
        if (flags.references)
          throw new CliError('usage', '--references lists what uses a page, not a Library item.')
        return showLibraryItem(this, args.page, flags.workspace)
      }
      needSection(false)
      page = await withPages(
        async (site) => {
          const found = await findPage(site, args.page)
          const shown = await pageShown(site.db, found.doc.key, site.workspace)
          if (!shown) throw new CliError('not_found', `"${args.page}" is not a page.`)
          return {
            ...shown,
            workspace: site.workspace?.name ?? null,
            ...(flags.references
              ? { references: await referencesTo(site.db, found.doc.key, signedInPerson(), paging) }
              : {}),
          }
        },
        { workspace: flags.workspace, reading: true },
      )
    }
    this.say(`${page.path}  (${page.typeName}, ${page.type})`)
    this.say(`  key      ${page.key}`)
    if (page.workspace) this.say(`  in       the workspace "${page.workspace}"`)
    for (const variant of page.variants)
      this.say(
        `  ${variant.culture ? `${variant.culture.padEnd(8)} ` : ''}"${variant.name}", ${STATES[variant.state] ?? variant.state}`,
      )
    const schedule = page.schedule ?? []
    for (const entry of schedule)
      this.say(
        `  ${entry.culture ? `${entry.culture.padEnd(8)} ` : ''}scheduled${entry.publishAt ? `  publish ${entry.publishAt}` : ''}${entry.unpublishAt ? `  unpublish ${entry.unpublishAt}` : ''}`,
      )
    sayValues(this, page.values)
    if (page.references) {
      this.say(`\n  ${usedByWords(page.references)}`)
      for (const line of referenceLines(page.references)) this.say(line)
      const showing = showingWords(
        paging.skip,
        page.references.items.length,
        namedOf(page.references),
      )
      if (showing) this.say(`\n  ${showing}`)
    }
    return {
      key: page.key,
      path: page.path,
      type: page.type,
      variants: page.variants,
      values: page.values,
      schedule,
      workspace: page.workspace ?? null,
      ...(page.references ? { references: page.references } : {}),
    }
  }
}
