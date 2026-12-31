import {
  ContentQueryRefused,
  NAME_OPS,
  PROPERTY_OPS,
  parseContentQuery,
  QUERY_STATES,
  type QueryResult,
  queryDocuments,
  SORT_FIELDS,
} from '@crombolo/data'
import { commandQueryScope } from '@crombolo/server'
import { Flags } from '@oclif/core'
import { BaseCommand } from '../../base.ts'
import { CliError } from '../../errors.ts'
import { type HostedSite, hostedOrHere } from '../../profiles/choose.ts'
import { signedInPerson } from '../../support/acting.ts'
import { laterPlace } from '../../support/hosted-workspace.ts'
import { workspaceFlag, workspaceForPages } from '../../support/in-workspace.ts'
import {
  libraryPath,
  needLibraryVerb,
  needSection,
  refersToLibrary,
} from '../../support/library.ts'
import { libraryScope } from '../../support/library-content.ts'
import { connectSite, needEnvironment, profileFlags } from '../../support/remote.ts'
import { siteConfig } from '../../support/site.ts'
import { resolveItem, withSite } from '../../support/tree.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** `--where "price gte 10"`: an alias, an operator, then the value, which may hold spaces. */
export function whereClause(text: string): { alias: string; op: string; value?: string } {
  const [alias = '', op = '', ...rest] = text.trim().split(/\s+/)
  if (!alias || !PROPERTY_OPS.includes(op as never))
    throw new CliError('usage', `--where "${text}" is not "<alias> <op> [value]".`, {
      hint: `The operators are ${PROPERTY_OPS.join(', ')}.`,
    })
  return rest.length > 0 ? { alias, op, value: rest.join(' ') } : { alias, op }
}

export default class ContentFind extends BaseCommand {
  static override summary = 'find pages by their type, place, dates, state, name, text and values'
  static override description = [
    'Answers from the drafts, as the back office shows them. It answers as you, within your start folders and what you may read, here and on a hosted site chosen with --profile. Here, with nobody signed in, it sees everything.',
    'A value comparison reads the property as its editor stores it, so numbers and dates compare as numbers and dates. Structured values (blocks, pickers, rich text) take only `exists` and `empty`; --text searches them.',
    '`--under library:/` searches the Library’s elements instead, and `--under library:/<folder>` those in a folder. The Library is searched on this site’s own database only.',
  ].join('\n\n')
  static override examples = [
    '<%= config.bin %> content find --type newsPage --updated-from 2026-10-01 --where "summary empty"',
    '<%= config.bin %> content find --under /Products --where "price gte 10" --sort updateDate --desc',
    '<%= config.bin %> content find --text harbour --state changed --profile production -o json',
    '<%= config.bin %> content find --under library:/Menus --type menu',
  ]
  static override flags = {
    type: Flags.string({
      summary: 'a content type, by alias or key',
      helpValue: '<alias>',
      multiple: true,
    }),
    name: Flags.string({ summary: 'the page name to match', helpValue: '<text>' }),
    'name-match': Flags.string({
      summary: 'how --name matches',
      options: [...NAME_OPS],
      default: 'contains',
    }),
    text: Flags.string({
      summary: 'words in the page, through the search index',
      helpValue: '<words>',
    }),
    under: Flags.string({
      summary: 'only pages below this one; library:/… for the Library, or a folder in it',
      helpValue: '<path|uuid>',
    }),
    parent: Flags.string({
      summary: 'only the children of this page, or of a Library folder',
      helpValue: '<path|uuid>',
    }),
    'max-depth': Flags.integer({ summary: 'how many levels below --under or --parent', min: 0 }),
    'created-from': Flags.string({ summary: 'created on or after', helpValue: '<date>' }),
    'created-to': Flags.string({ summary: 'created on or before', helpValue: '<date>' }),
    'updated-from': Flags.string({ summary: 'last saved on or after', helpValue: '<date>' }),
    'updated-to': Flags.string({ summary: 'last saved on or before', helpValue: '<date>' }),
    state: Flags.string({
      summary: 'published, draft, changed (published with unpublished changes) or trashed',
      options: [...QUERY_STATES],
      multiple: true,
    }),
    culture: Flags.string({
      summary: 'names, states and values in this language',
      helpValue: '<iso>',
    }),
    where: Flags.string({
      summary: 'a value test: "<alias> <op> [value]", up to five',
      helpValue: '"<alias> <op> [value]"',
      multiple: true,
    }),
    sort: Flags.string({ summary: 'what to order by', options: [...SORT_FIELDS], default: 'name' }),
    desc: Flags.boolean({ summary: 'newest, last or Z first' }),
    skip: Flags.integer({ summary: 'how many to skip', min: 0, default: 0 }),
    take: Flags.integer({ summary: 'how many to return', min: 1, max: 100, default: 25 }),
    workspace: workspaceFlag,
    ...profileFlags,
    profile: Flags.string({
      summary: 'search the site this profile names; a hosted one as you, signed in',
      helpValue: '<name>',
    }),
  }
  static override access = 'site' as const
  static override section = ['site', 'library'] as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    outputFields: [
      { name: 'total', type: 'integer' },
      {
        name: 'exact',
        type: 'boolean',
        description: 'false when only the first 1,000 matches were checked for what you may see',
      },
      {
        name: 'items',
        type: 'array',
        items: {
          type: 'object',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'name', type: 'string' },
            {
              name: 'path',
              type: 'array',
              items: {
                type: 'object',
                fields: [
                  { name: 'id', type: 'string' },
                  { name: 'name', type: 'string' },
                ],
              },
            },
            {
              name: 'contentType',
              type: 'object',
              fields: [
                { name: 'id', type: 'string' },
                { name: 'alias', type: 'string' },
              ],
            },
            { name: 'state', type: 'string' },
            { name: 'createDate', type: 'string' },
            { name: 'updateDate', type: 'string' },
          ],
        },
      },
    ],
    errors: ['not_found', 'refused', 'usage', 'unavailable'],
  } as const

  async run() {
    const { flags } = await this.parse(ContentFind)
    const range = (from?: string, to?: string) =>
      from || to ? { ...(from ? { from } : {}), ...(to ? { to } : {}) } : undefined
    const body = {
      entity: 'document',
      contentTypes: flags.type,
      name: flags.name ? { op: flags['name-match'], value: flags.name } : undefined,
      text: flags.text,
      maxDepth: flags['max-depth'],
      created: range(flags['created-from'], flags['created-to']),
      updated: range(flags['updated-from'], flags['updated-to']),
      state: flags.state,
      culture: flags.culture,
      properties: flags.where?.map(whereClause),
      sort: { by: flags.sort, dir: flags.desc ? 'desc' : 'asc' },
      skip: flags.skip,
      take: flags.take,
    }

    const site = hostedOrHere(flags)
    const scopes = [flags.under, flags.parent].filter((ref): ref is string => ref !== undefined)
    const library =
      site === undefined
        ? (await Promise.all(scopes.map((ref) => refersToLibrary(ref, flags.workspace)))).some(
            Boolean,
          )
        : scopes.some((ref) => libraryPath(ref) !== undefined)
    if (library && site)
      throw new CliError(
        'refused',
        'The Library is searched on this site’s own database only: leave out --profile.',
      )
    if (library && flags.text !== undefined)
      throw new CliError('usage', '--text searches pages only: leave it out for the Library.')
    needSection(library)
    if (library) needLibraryVerb('read')
    const result = site
      ? await this.#remote(site, body, flags.under, flags.parent, flags.workspace)
      : library
        ? await this.#library(body, flags.under, flags.parent, flags.workspace)
        : await this.#local(body, flags.under, flags.parent, flags.workspace)

    for (const item of result.items) {
      const path = [...item.path.map((step) => step.name), item.name].join(' / ')
      this.say(`  ${item.state.padEnd(9)} ${item.contentType.alias.padEnd(20)} ${path}`)
    }
    if (result.items.length === 0)
      this.say(library ? '  Nothing in the Library matches.' : '  No pages match.')
    else
      this.say(
        `\n  ${result.items.length} of ${result.total}${result.exact ? '' : ' or more (only the first 1,000 matches were checked)'}`,
      )
    return result
  }

  async #local(
    body: Record<string, unknown>,
    under: string | undefined,
    parent: string | undefined,
    named: string | undefined,
  ): Promise<QueryResult> {
    return withSite(async (db) => {
      const workspace = (await workspaceForPages(db, await siteConfig(), named, { reading: true }))
        ?.id
      const place = async (ref: string | undefined) =>
        ref ? (await resolveItem(db, 'content', ref, workspace)).key : undefined
      const parsed = parseContentQuery({
        ...body,
        under: await place(under),
        parent: await place(parent),
      })
      if (!parsed.ok)
        throw new CliError('usage', parsed.problems[0] as string, { details: parsed.problems })
      try {
        return await queryDocuments(db, parsed.query, commandQueryScope(signedInPerson(), false), {
          workspace,
        })
      } catch (error) {
        if (error instanceof ContentQueryRefused) throw new CliError('refused', error.message)
        throw error
      }
    })
  }

  async #library(
    body: Record<string, unknown>,
    under: string | undefined,
    parent: string | undefined,
    named: string | undefined,
  ): Promise<QueryResult> {
    return withSite(async (db) => {
      const workspace = (await workspaceForPages(db, await siteConfig(), named, { reading: true }))
        ?.id
      const parsed = parseContentQuery({
        ...body,
        under: await libraryScope({ db }, under, workspace),
        parent: await libraryScope({ db }, parent, workspace),
      })
      if (!parsed.ok)
        throw new CliError('usage', parsed.problems[0] as string, { details: parsed.problems })
      try {
        return await queryDocuments(db, parsed.query, commandQueryScope(signedInPerson(), true), {
          library: true,
          workspace,
        })
      } catch (error) {
        if (error instanceof ContentQueryRefused) throw new CliError('refused', error.message)
        throw error
      }
    })
  }

  async #remote(
    site: HostedSite,
    body: Record<string, unknown>,
    under: string | undefined,
    parent: string | undefined,
    named: string | undefined,
  ): Promise<QueryResult> {
    // A path names a page in this site's tree; a hosted one is reached by key.
    for (const [flag, ref] of [
      ['--under', under],
      ['--parent', parent],
    ] as const)
      if (ref && !UUID.test(ref))
        throw new CliError('usage', `${flag} takes a page's uuid on a hosted site.`)
    const { discovery, client, environment } = await connectSite(site)
    if (!discovery.capabilities?.includes('content-query'))
      throw new CliError(
        'refused',
        `${discovery.name} does not offer content search to the command line.`,
      )
    const id = needEnvironment(environment, discovery)
    const place = await laterPlace(
      discovery,
      (path, method, sent) =>
        client.json(`environments/${id}/${path}`, {
          method,
          ...(sent === undefined
            ? {}
            : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) }),
        }),
      named,
      { reading: true },
    )
    return client.json<QueryResult>(`environments/${id}/content/query`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...place },
      body: JSON.stringify({ ...body, under, parent }),
    })
  }
}
