/**
 * A page as a command names, reads and changes it (story 253): the same operations as the back
 * office, with values read in the shorthand content files use.
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { DocumentOperations } from '@crombolo/content'
import {
  type ContentTypeAggregate,
  type DocumentAggregate,
  type DocumentValidationError,
  type DocumentValue,
  ObjectTypes,
} from '@crombolo/core'
import {
  describeRefFailure,
  isOfType,
  LanguageRepository,
  type NameTaken,
  type Workspace,
} from '@crombolo/data'
import { CommandRefusal } from '../command-refusal.ts'
import { formsToPick } from '../form-picks.ts'
import {
  type PropertyEditor,
  type SchemaLookup,
  schemaLookup,
  type shorthandReader,
  siteValueRefs,
  typedValue,
  valueWriter,
} from '../seed/values.ts'
import { namedPath, pageReader } from '../undo.ts'
import { type CommandSite, type ContentAsked, type Place, placeOf } from './asked.ts'
import { errorLine, libraryHint, notALibraryPath } from './library.ts'
import { resolveWithin } from './reach.ts'

export interface PageSite extends CommandSite {
  lookup: SchemaLookup
  operations: DocumentOperations
  writer: ReturnType<typeof valueWriter>
  reader: ReturnType<typeof shorthandReader>
  /** The site's languages: the default first. */
  languages: string[]
  /** Whom it answers; undefined for the command line itself. */
  person: Principal | undefined
  place: Place
  /** The workspace it reads and writes in; none for Main, and for one still to be opened. */
  readonly workspace: Workspace | undefined
}

/** The site's pages, in the place asked for. */
export async function withPages<T>(
  asked: ContentAsked,
  work: (site: PageSite) => Promise<T>,
  options: { reading?: boolean } = {},
): Promise<T> {
  return asked.withSite(async (open) => {
    const { db, config } = open
    const place = await placeOf(open, asked, options)
    const { workspace } = place
    const operations = await place.documents()
    const lookup = schemaLookup(db, workspace)
    const languages = (await new LanguageRepository(db).all())
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
      .map((l) => l.isoCode)
    return work({
      ...open,
      lookup,
      operations,
      writer: valueWriter(
        lookup,
        siteValueRefs(
          db,
          workspace?.id,
          () => formsToPick(db, config, workspace),
          (types, ref) => resolveWithin(db, asked.person, types, ref, workspace?.id),
        ),
      ),
      reader: pageReader(db, lookup, workspace?.id),
      languages,
      person: asked.person,
      place,
      get workspace() {
        return place.workspace
      },
    })
  })
}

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

/** A language as the site writes it, however it was typed. */
export const languageNamed = (site: Pick<PageSite, 'languages'>, culture: string): string =>
  site.languages.find((iso) => iso.toLowerCase() === culture.toLowerCase()) ?? culture

/**
 * The languages a publish takes live: the one named, or every one the page has; none for a
 * page that is the same in each.
 */
export const languagesPublished = (
  type: Pick<ContentTypeAggregate, 'variesByCulture'>,
  variants: ReadonlyArray<{ culture: string | null }>,
  culture: string | undefined,
): string[] => {
  if (!type.variesByCulture) return []
  return culture === undefined ? variants.flatMap((v) => v.culture ?? []) : [culture]
}

/** The page a path or key names, with its type and its properties' editors. */
export async function findPage(site: PageSite, ref: string): Promise<FoundPage> {
  notALibraryPath(ref)
  const { db, person, workspace } = site
  const resolved = await resolveWithin(db, person, [ObjectTypes.Document], ref, workspace?.id)
  if (!resolved.ok)
    throw new CommandRefusal(
      'not_found',
      describeRefFailure(ref, resolved),
      await libraryHint(db, person, ref, workspace?.id),
    )
  if (!isOfType(resolved.node, ObjectTypes.Document, site.workspace?.id))
    throw new CommandRefusal('not_found', `"${ref}" is not a page.`)
  const doc = await site.operations.repository.byKey(resolved.node.key)
  if (!doc) throw new CommandRefusal('not_found', `"${ref}" is not a page.`)
  const type = await site.lookup.typeByKey('document', doc.contentTypeKey)
  if (!type) throw new CommandRefusal('not_found', `The type of "${ref}" is not on this site.`)
  return {
    doc,
    type,
    editors: await site.lookup.editorsOf('document', type),
    path: await pagePath(site, doc.key),
  }
}

/** Values by property alias, as the shorthand writes them. */
export type Sets = ReadonlyArray<[string, string]>

/**
 * Values set on a page's own values: each converted by its property's editor,
 * in the culture given or none; refused, naming it, when one cannot be.
 */
export async function withValuesSet(
  site: PageSite,
  page: { key: string; type: ContentTypeAggregate; editors: Map<string, PropertyEditor> },
  values: readonly DocumentValue[],
  sets: Sets,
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
      throw new CommandRefusal(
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
      throw new CommandRefusal(
        'refused',
        `Nothing was changed: "${page.type.alias}" has no property "${alias}".`,
        `\`crombolo types show ${page.type.alias}\` lists its properties.`,
      )
    if (culture && !property.variesByCulture)
      throw new CommandRefusal(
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
      throw new CommandRefusal('refused', `Nothing was changed: ${alias}: ${converted.message}.`)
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

type Written = Awaited<ReturnType<DocumentOperations['save']>>

/** Story 887: how to name a language, after a refusal that asks for one. */
export const languageHint = ({ languages }: { languages?: string[] }): string | undefined =>
  languages && `Name one with --culture: ${languages.join(', ')}.`

/** An operation's refusal, with each property's reasons. */
export function refusedPage(result: Extract<Written, { ok: false }>): CommandRefusal {
  const errors = (result as { errors?: DocumentValidationError[] }).errors ?? []
  const approval = result.kind === 'needsApproval'
  return new CommandRefusal(
    approval ? 'approval' : kindOf(result.kind),
    approval ? result.reason : `Nothing was changed: ${result.reason}`,
    languageHint(result),
    errors.length > 0 ? { details: errors.map(errorLine) } : {},
  )
}

/** The refusal an operation's own is, but for one waiting on an approval. */
export const kindOf = (kind: string) =>
  kind === 'notFound' ? 'not_found' : kind === 'covered' ? 'covered' : 'refused'

/**
 * A page saved, as the back office's Save does; with `publish`, saved and published in one step,
 * so a page that cannot be published is not changed: in the languages given, or all of them
 * for none. Answers the names it took for want of those asked for.
 */
export async function savePage(
  asked: ContentAsked,
  site: PageSite,
  key: string,
  input: Parameters<DocumentOperations['save']>[2],
  publish: boolean,
  cultures: string[] = [],
  /** Whether it is only tried. */
  dryRun = false,
): Promise<NameTaken[]> {
  const actor = asked.actor()
  const operations = dryRun ? (await site.place.tried()).documents : site.operations
  // Read and written in one go, so there is no older copy to check a revision against.
  const saved = publish
    ? await operations.saveAndPublish(actor, key, input, cultures.length > 0 ? cultures : null, {
        overwrite: true,
      })
    : await operations.save(actor, key, input, { overwrite: true })
  if (!saved.ok) throw refusedPage(saved)
  return saved.named ?? []
}

/** A page's or element's names in each language, with one given in `culture`. */
export function variantsNamed(doc: DocumentAggregate, culture: string | null, name?: string) {
  const variants = doc.variants.map(({ culture, segment, name }) => ({ culture, segment, name }))
  if (name === undefined) return variants
  const at = variants.findIndex((v) => v.culture === culture && v.segment === null)
  if (at >= 0) variants[at] = { culture, segment: null, name }
  else variants.push({ culture, segment: null, name })
  return variants
}
