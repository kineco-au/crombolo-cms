/**
 * Pages written from the command line (story 253): made and changed in the
 * site's database through the same operations as the back office, with values
 * read in the shorthand content files use, by the converter `site apply`
 * uses. `content new`, `content update`, `content show` and `content block`
 * share it.
 */
import { readFileSync } from 'node:fs'
import {
  type ContentTypeAggregate,
  type DocumentAggregate,
  type DocumentValidationError,
  type DocumentValue,
  normaliseUuid,
  ObjectTypes,
  validationPath,
} from '@crombolo/core'
import {
  type Db,
  describeRefFailure,
  isOfType,
  LanguageRepository,
  looksLikeKey,
  nameTakenWords,
  resolveNodeRef,
  type Workspace,
} from '@crombolo/data'
import {
  bootstrapDatabase,
  type CromboloConfig,
  formsToPick,
  namedPath,
  type PropertyEditor,
  pageReader,
  type SchemaLookup,
  schemaLookup,
  type shorthandReader,
  siteDocumentOperations,
  siteValueRefs,
  typedValue,
  valueWriter,
} from '@crombolo/server'
import { Flags } from '@oclif/core'
import { CliError } from '../errors.ts'
import { approvalHint, commandActor } from './acting.ts'
import { shownValue } from './describe.ts'
import {
  heldIn,
  reasonFlag,
  refusalWords,
  skipApprovalFlag,
  withoutApprovalFlag,
  workspaceFlag,
  workspaceForPages,
} from './in-workspace.ts'
import { libraryHint, notALibraryPath } from './library.ts'
import { type Io, siteConfig } from './site.ts'

export { typedValue }

export interface PageSite {
  db: Db
  config: CromboloConfig
  lookup: SchemaLookup
  operations: Awaited<ReturnType<typeof siteDocumentOperations>>['operations']
  writer: ReturnType<typeof valueWriter>
  reader: ReturnType<typeof shorthandReader>
  /** The site's languages: the default first. */
  languages: string[]
  /** The workspace it reads and writes in; none for Main. */
  workspace?: Workspace
}

/** The site's database and the page operations, in the workspace named, for one command. */
export async function withPages<T>(
  work: (site: PageSite) => Promise<T>,
  options: { workspace?: string; reading?: boolean } = {},
): Promise<T> {
  const config = await siteConfig()
  const { db } = await bootstrapDatabase(config)
  try {
    const workspace = await workspaceForPages(db, config, options.workspace, options)
    const { operations } = await siteDocumentOperations(db, config, { workspace })
    const lookup = schemaLookup(db, workspace)
    const languages = (await new LanguageRepository(db).all())
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
      .map((l) => l.isoCode)
    return await work({
      db,
      config,
      lookup,
      operations,
      writer: valueWriter(
        lookup,
        siteValueRefs(db, workspace?.id, () => formsToPick(db, config, workspace)),
      ),
      reader: pageReader(db, lookup, workspace?.id),
      languages,
      workspace,
    })
  } finally {
    await db.close()
  }
}

/** The person at this command line, under the rules a back office save follows. */
export const pageActor = (skipApproval = false, withoutApproval = false, reason?: string) =>
  commandActor({ skipApproval, withoutApproval, ...(reason !== undefined ? { reason } : {}) })

export interface FoundPage {
  doc: DocumentAggregate
  type: ContentTypeAggregate
  editors: Map<string, PropertyEditor>
  /** Its place by name, `/Home/Visit us`. */
  path: string
}

/** A page's place by name, `/Home/Visit us`, as the workspace has it. */
export const pagePath = async (site: PageSite, key: string): Promise<string> =>
  `/${(await namedPath(site.db, key, 'content', site.workspace?.id)) ?? ''}`

/** The page a path or key names, with its type and its properties' editors. */
export async function findPage(site: PageSite, ref: string): Promise<FoundPage> {
  notALibraryPath(ref)
  const resolved = await resolveNodeRef(site.db, [ObjectTypes.Document], ref, site.workspace?.id)
  if (!resolved.ok)
    throw new CliError(
      'not_found',
      describeRefFailure(ref, resolved),
      await libraryHint(site.db, ref),
    )
  if (!isOfType(resolved.node, ObjectTypes.Document, site.workspace?.id))
    throw new CliError('not_found', `"${ref}" is not a page.`)
  const doc = await site.operations.repository.byKey(resolved.node.key)
  if (!doc) throw new CliError('not_found', `"${ref}" is not a page.`)
  const type = await site.lookup.typeByKey('document', doc.contentTypeKey)
  if (!type) throw new CliError('not_found', `The type of "${ref}" is not on this site.`)
  return {
    doc,
    type,
    editors: await site.lookup.editorsOf('document', type),
    path: await pagePath(site, doc.key),
  }
}

/** `alias=value` pairs, and `alias=file` pairs read from the file. */
export function setsOf(
  sets: readonly string[] = [],
  files: readonly string[] = [],
): Array<[string, string]> {
  const split = (pair: string, flag: string): [string, string] => {
    const at = pair.indexOf('=')
    if (at <= 0)
      throw new CliError('usage', `${flag} takes <property>=<value>: "${pair}" has no "=".`)
    return [pair.slice(0, at).trim(), pair.slice(at + 1)]
  }
  return [
    ...sets.map((pair) => split(pair, '--set')),
    ...files.map((pair) => {
      const [alias, file] = split(pair, '--set-file')
      try {
        return [alias, readFileSync(file, 'utf8')] as [string, string]
      } catch {
        throw new CliError('not_found', `--set-file: there is no file "${file}".`)
      }
    }),
  ]
}

/**
 * Values set on a page's own values: each converted by its property's editor,
 * in the culture given or none; refused, naming it, when one cannot be.
 */
export async function withValuesSet(
  site: PageSite,
  page: { key: string; type: ContentTypeAggregate; editors: Map<string, PropertyEditor> },
  values: readonly DocumentValue[],
  sets: ReadonlyArray<[string, string]>,
  unset: readonly string[],
  culture: string | null,
): Promise<DocumentValue[]> {
  const out: DocumentValue[] = values.map(({ alias, culture, segment, environment, value }) => ({
    alias,
    culture,
    segment,
    ...(environment ? { environment } : {}),
    value,
  }))
  /** `title@production`: a property, and the environment it is set for (story 387). */
  const target = (named: string) => {
    const [alias, environment] = named.split('@') as [string, string | undefined]
    const property = propertyOf(alias)
    if (environment !== undefined && !property.variesByEnvironment)
      throw new CliError(
        'refused',
        `Nothing was changed: "${alias}" is the same in every environment, so it takes no @${environment}.`,
      )
    return { alias, property, environment: environment ?? null }
  }
  const same = (v: DocumentValue, alias: string, at: string | null, environment: string | null) =>
    v.alias === alias &&
    v.culture === at &&
    v.segment === null &&
    (v.environment ?? null) === environment
  const propertyOf = (alias: string) => {
    const property = page.editors.get(alias)
    if (!property)
      throw new CliError(
        'refused',
        `Nothing was changed: "${page.type.alias}" has no property "${alias}".`,
        {
          hint: `\`crombolo types show ${page.type.alias}\` lists its properties.`,
        },
      )
    if (culture && !property.variesByCulture)
      throw new CliError(
        'refused',
        `Nothing was changed: "${alias}" is the same in every language, so it takes no --culture.`,
      )
    return property
  }
  // A value in a language with none named is in the site's default one, as a new page's is.
  const cultureOf = (property: PropertyEditor) =>
    property.variesByCulture ? (culture ?? site.languages[0] ?? null) : null
  for (const [named, text] of sets) {
    const { alias, property, environment } = target(named)
    const converted = await site.writer.convert(
      property.editor,
      typedValue(property.editor, text),
      page.key,
      alias,
    )
    if (!converted.ok)
      throw new CliError('refused', `Nothing was changed: ${alias}: ${converted.message}.`)
    const at = cultureOf(property)
    const existing = out.findIndex((v) => same(v, alias, at, environment))
    const value = {
      alias,
      culture: at,
      segment: null,
      ...(environment ? { environment } : {}),
      value: converted.value,
    }
    if (existing >= 0) out[existing] = value
    else out.push(value)
  }
  for (const named of unset) {
    const { alias, property, environment } = target(named)
    const at = cultureOf(property)
    const index = out.findIndex((v) => same(v, alias, at, environment))
    // An environment's value is cleared by sending it empty: one left out is kept (story 387).
    if (index >= 0 && environment) out[index] = { ...(out[index] as DocumentValue), value: null }
    else if (index >= 0) out.splice(index, 1)
  }
  return out
}

type Written = Awaited<ReturnType<PageSite['operations']['save']>>

/** An operation's refusal as the command's failure, with each property's reasons. */
export function refusedPage(result: Extract<Written, { ok: false }>): CliError {
  const errors = (result as { errors?: DocumentValidationError[] }).errors ?? []
  return new CliError(
    result.kind === 'notFound' ? 'not_found' : 'refused',
    result.kind === 'needsApproval'
      ? approvalHint(result.reason)
      : `Nothing was changed: ${refusalWords(result)}`,
    errors.length > 0
      ? {
          details: errors.map(
            (e) =>
              `${e.alias}${e.culture ? ` (${e.culture})` : ''}${e.path ? ` at ${validationPath(e)}` : ''}: ${e.messages.join('; ')}`,
          ),
        }
      : undefined,
  )
}

/**
 * A page saved, as the back office's Save does; with --publish, saved and
 * published in one step, so a page that cannot be published is not changed. `said` says
 * what was done, once it has been.
 */
export async function savePage(
  io: Io,
  site: PageSite,
  key: string,
  input: Parameters<PageSite['operations']['save']>[2],
  flags: {
    publish?: boolean
    'skip-approval'?: boolean
    'without-approval'?: boolean
    reason?: string
  },
  said: () => void,
) {
  const actor = pageActor(flags['skip-approval'], flags['without-approval'], flags.reason)
  // Read and written in one go, so there is no older copy to check a revision against.
  const saved = flags.publish
    ? await site.operations.saveAndPublish(actor, key, input, null, { overwrite: true })
    : await site.operations.save(actor, key, input, { overwrite: true })
  if (!saved.ok) throw refusedPage(saved)
  said()
  for (const named of saved.named ?? []) io.say(`  ${nameTakenWords(named)}`)
  saySaved(io, site.workspace, flags.publish === true)
  return saved.named ?? []
}

/** A draft saved in a workspace, and in Main. */
export const DRAFT_THERE = '\nA draft: `crombolo content publish --workspace` publishes it there.'
export const DRAFT_HERE = '\nA draft: `crombolo content publish` takes it live.'

/** What a page saved is now: live, a draft, or in a workspace waiting for its merge. */
export function saySaved(io: Io, workspace: Workspace | undefined, published: boolean): void {
  if (published) io.say('  published')
  if (workspace) {
    if (!published) io.say(DRAFT_THERE)
    io.say(heldIn(workspace))
  } else if (!published) io.say(DRAFT_HERE)
}

/** The flags every command that writes a page takes. */
export const pageFlags = {
  set: Flags.string({
    summary: 'a value, in the shorthand content files use; JSON for a toggle, number or list',
    helpValue: '<property>=<value>',
    multiple: true,
  }),
  'set-file': Flags.string({
    summary: 'a value read from a file: Markdown for rich text, say',
    helpValue: '<property>=<file>',
    multiple: true,
  }),
  culture: Flags.string({
    summary: 'the language the values and name are in, for a page that varies by language',
    helpValue: '<iso>',
  }),
  publish: Flags.boolean({ summary: 'publish it too, as `content publish` would' }),
  'skip-approval': skipApprovalFlag,
  'without-approval': withoutApprovalFlag,
  reason: reasonFlag,
  'dry-run': Flags.boolean({ summary: 'say what would change, and change nothing' }),
  workspace: workspaceFlag,
}

interface ShownBlock {
  type: string
  alias?: string
  key: string
  values: Record<string, unknown>
}

const isBlocks = (value: unknown): value is ShownBlock[] =>
  Array.isArray(value) &&
  value.every((b) => typeof b === 'object' && b !== null && 'type' in b && 'key' in b)

/** A page's values as `content show` prints them, each block with its alias, type and key. */
export function sayValues(
  io: Io,
  values: ReadonlyArray<{ property: string; culture: string | null; value: unknown }>,
): void {
  for (const v of values) {
    const label = `${v.property}${v.culture ? ` (${v.culture})` : ''}`
    if (isBlocks(v.value)) {
      io.say(`\n  ${label}`)
      for (const block of v.value) {
        io.say(`    ${block.alias ?? '(no alias)'}  ${block.type}  ${block.key}`)
        for (const [alias, value] of Object.entries(block.values))
          io.say(`      ${alias.padEnd(20)} ${shownValue(value)}`)
      }
    } else io.say(`  ${label.padEnd(22)} ${shownValue(v.value)}`)
  }
}

/** A key that looks like one, or undefined. */
export const keyIn = (ref: string) => (looksLikeKey(ref) ? normaliseUuid(ref) : undefined)
