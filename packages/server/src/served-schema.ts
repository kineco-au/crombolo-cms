/**
 * What of the site's schema the served copy holds (story 395), from the changes a
 * host reported applying there. Schema is served when the change that last touched
 * it was reported, or came before the oldest one reported. Only what the served
 * copy does not have at all is held back from making content; a page using
 * anything not yet served names the changes it needs.
 */
import { WORKSPACE_OPERATIONS } from '@crombolo/api-management'
import {
  isOldLayoutKey,
  normaliseUuid,
  problemDetails,
  problemResponse,
  typeTemplateKey,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  type Db,
  type FileVersion,
  ServedChangeRepository,
} from '@crombolo/data'

/** Where a type and its template are kept now, and were before 0.94 (stories 509, 520). */
const HISTORY_FILES = ['components/', 'schema/content-types/']

/** What a page needs, by the kind a host is told. */
export type NeededKind = 'documentType' | 'elementType' | 'template'

/** One unserved change a page needs, and what for. */
export interface NeededChange {
  key: string
  name: string | null
  items: Array<{ kind: NeededKind; alias: string }>
}

interface Identity {
  kind: NeededKind
  key: string
  alias: string
}

interface Item extends Identity {
  made: boolean
  changes: Array<{ key: string; name: string | null }>
}

/** What the served copy lacks, when a host has reported anything. */
export interface ServedView {
  /** Types and element types the served copy does not have. */
  hiddenTypes: ReadonlySet<string>
  /** Templates, by component key, the served copy does not have. */
  hiddenTemplates: ReadonlySet<string>
  /** Everything touched since, made or changed, by its key. */
  pending: ReadonlyMap<string, Item>
}

/** A type's definition, `<alias>.type.ts`: in content-types/ since story 520, in 0.93's folders before. */
const TYPE_DEFINITION =
  /^components\/(?:content-types|pages|blocks|compositions)\/(?:.+\/)?([^/]+)\.type\.ts$/
/** A type's definition before 0.93: TOML under schema/ (story 509). */
const TOML_DEFINITION = /^schema\/content-types\/(?:.+\/)?([^/]+)\.toml$/
/** A template where 0.93 or 0.92 kept it, by its name. */
const OLD_TEMPLATE =
  /^components\/(?:(?:pages|blocks|compositions)\/(?:.+\/)?([^/]+)\.tsx|([^/]+)\.tsx|([^/]+)\/page\.tsx)$/
/** Where a type was kept before 0.94. */
const OLD_DEFINITIONS = [
  'schema/content-types/',
  'components/pages/',
  'components/blocks/',
  'components/compositions/',
]
const isDefinition = (path: string) => TYPE_DEFINITION.test(path) || TOML_DEFINITION.test(path)
const isCurrentType = (path: string) =>
  path.startsWith('components/content-types/') && TYPE_DEFINITION.test(path)

const cache = new WeakMap<Db, { revision: string; view: ServedView | undefined }>()

/** The served copy's view of the schema, or undefined while nothing is reported. */
export async function servedView(db: Db): Promise<ServedView | undefined> {
  const served = new ServedChangeRepository(db)
  const revision = await served.revision()
  const known = cache.get(db)
  if (known?.revision === revision) return known.view
  const view = await build(db, served)
  cache.set(db, { revision, view })
  return view
}

/**
 * Story 551: each type and template is followed by its key across the places it was kept,
 * and a change that moved a type from an older place or format (`upgrade definitions`) is
 * a conversion: the live site runs its own, so it counts as served and never makes a type.
 */
async function build(db: Db, served: ServedChangeRepository): Promise<ServedView | undefined> {
  const reported = await served.keys()
  if (reported.size === 0) return undefined
  const since = (await served.since())?.getTime() ?? Number.POSITIVE_INFINITY
  const versions = await served.fileVersions(HISTORY_FILES)
  const byPath = new Map<string, FileVersion[]>()
  for (const v of versions) byPath.set(v.path, [...(byPath.get(v.path) ?? []), v])
  const hashes = new Map<string, string>()
  for (const [path, vs] of byPath) {
    if (!isDefinition(path)) continue
    const hash = [...vs].reverse().find((v) => v.afterHash)?.afterHash ?? vs[0]?.beforeHash
    if (hash) hashes.set(path, hash)
  }
  const texts = await served.texts([...hashes.values()])
  const typeKeys = new Map(
    [...(await new ContentTypeRepository(db).aliasesByKey())].map(([key, alias]) => [alias, key]),
  )
  // Story 498: a template is its page type's, so it answers to a key made from the type's.
  const componentKeys = new Map([...typeKeys].map(([alias, key]) => [alias, typeTemplateKey(key)]))

  const identities = new Map<string, Identity>()
  const histories = new Map<string, FileVersion[]>()
  const follow = (paths: ReadonlySet<string>) => {
    for (const v of versions) {
      const identity = identities.get(v.path)
      if (identity && paths.has(v.path))
        histories.set(identity.key, [...(histories.get(identity.key) ?? []), v])
    }
  }
  for (const [path, hash] of hashes) {
    const identity = typeIdentity(path, texts.get(hash), typeKeys)
    if (identity) identities.set(path, identity)
  }
  follow(new Set(identities.keys()))
  // From 0.95.3 a conversion drops the TOML from the site's list unrecorded (story 541): the lists kept still name it.
  const listedBefore = new Set<string>()
  for (const { path, text } of await served.listed(OLD_DEFINITIONS)) {
    const identity = typeIdentity(path, text, typeKeys)
    if (identity) listedBefore.add(identity.key)
  }
  const conversions = new Set<string>()
  for (const [key, vs] of histories) {
    const first = vs.findIndex((v) => v.made && isCurrentType(v.path))
    const at = vs[first]
    if (!at) continue
    let end = first
    while (vs[end + 1]?.changeKey === at.changeKey) end++
    const older = vs.slice(0, end + 1).some((v) => isOldLayoutKey(v.path))
    if (older || listedBefore.has(key)) conversions.add(at.changeKey)
    // What a release recorded of the older files after it, as each workspace opened, is not a change.
    histories.set(
      key,
      vs.filter((v, i) => i <= end || !isOldLayoutKey(v.path)),
    )
  }
  // A template moved in a conversion carries its older history; one left elsewhere is not a template.
  const templates = new Set<string>()
  for (const [path, vs] of byPath) {
    const last = vs[vs.length - 1] as FileVersion
    const moved = last.removed && conversions.has(last.changeKey)
    const identity = isDefinition(path) ? undefined : templateIdentity(path, moved, componentKeys)
    if (!identity) continue
    identities.set(path, identity)
    templates.add(path)
  }
  follow(templates)
  const isServed = (v: FileVersion) =>
    conversions.has(v.changeKey) ||
    reported.has(normaliseUuid(v.changeKey)) ||
    reported.has(normaliseUuid(v.bundleId)) ||
    v.startedAt.getTime() < since

  const hiddenTypes = new Set<string>()
  const hiddenTemplates = new Set<string>()
  const pending = new Map<string, Item>()
  for (const [key, vs] of histories) {
    const alive = new Set<string>()
    for (const v of vs) {
      if (isOldLayoutKey(v.path)) continue
      if (v.afterHash) alive.add(v.path)
      else alive.delete(v.path)
    }
    if (alive.size === 0) continue
    const unserved = vs.filter((v) => !isServed(v))
    if (unserved.length === 0) continue
    const identity = identities.get([...alive].pop() as string) as Identity
    const made = madeAt(vs, conversions)
    const held = made !== undefined && !isServed(made)
    const changes = [
      ...new Map(unserved.map((v) => [v.changeKey, { key: v.changeKey, name: v.changeName }])),
    ].map(([, c]) => c)
    pending.set(key, { ...identity, made: held, changes })
    if (held) (identity.kind === 'template' ? hiddenTemplates : hiddenTypes).add(key)
  }
  return { hiddenTypes, hiddenTemplates, pending }
}

/**
 * The first version of the change that last made the item: one that wrote it where nothing
 * was. A change that also removed it elsewhere moved it, and a conversion never makes it.
 */
function madeAt(versions: FileVersion[], conversions: ReadonlySet<string>) {
  const groups: FileVersion[][] = []
  for (const v of versions) {
    const group = groups[groups.length - 1]
    if (group?.[0]?.changeKey === v.changeKey) group.push(v)
    else groups.push([v])
  }
  return groups
    .reverse()
    .find((g) => g.every((v) => v.made) && !conversions.has((g[0] as FileVersion).changeKey))?.[0]
}

/** The lines of a TOML type file's `[content-type]` table. */
function tomlHeader(text: string): string {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^\s*\[content-type\]\s*$/.test(l))
  if (start < 0) return ''
  const end = lines.findIndex((l, i) => i > start && /^\s*\[/.test(l))
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n')
}

function typeIdentity(
  path: string,
  text: string | undefined,
  typeKeys: ReadonlyMap<string, string>,
): Identity | undefined {
  const definition = TYPE_DEFINITION.exec(path)
  if (definition) {
    const [, alias = ''] = definition
    const key =
      (text && /^\s*key:\s*['"]([0-9a-f-]{36})['"]/im.exec(text)?.[1]) || typeKeys.get(alias)
    if (!key) return undefined
    const element = Boolean(text?.includes('blockType('))
    return { kind: element ? 'elementType' : 'documentType', key: normaliseUuid(key), alias }
  }
  const toml = TOML_DEFINITION.exec(path)
  if (!toml) return undefined
  const header = text ? tomlHeader(text) : ''
  const alias = /^\s*alias\s*=\s*["']([^"']+)["']/m.exec(header)?.[1] ?? toml[1] ?? ''
  const key = /^\s*key\s*=\s*["']([0-9a-f-]{36})["']/im.exec(header)?.[1] || typeKeys.get(alias)
  if (!key) return undefined
  const element = /^\s*is-element\s*=\s*true\b/m.test(header)
  return { kind: element ? 'elementType' : 'documentType', key: normaliseUuid(key), alias }
}

/** A template beside its type, or, where `moved`, where 0.93 or 0.92 kept it. */
function templateIdentity(
  path: string,
  moved: boolean,
  componentKeys: ReadonlyMap<string, string>,
): Identity | undefined {
  const old = moved ? OLD_TEMPLATE.exec(path) : null
  const alias = old
    ? (old[1] ?? old[2] ?? old[3])
    : path.startsWith('components/content-types/')
      ? path
          .split('/')
          .pop()
          ?.replace(/\.[a-z]+$/i, '')
      : undefined
  const key = alias ? componentKeys.get(alias) : undefined
  return alias && key ? { kind: 'template', key: normaliseUuid(key), alias } : undefined
}

const ELEMENT_KEY = /"contentTypeKey"\s*:\s*"([0-9a-f-]{36})"/gi

/**
 * The unserved changes a page needs: those that made or last changed its type, its
 * template, or the element types its blocks use. Empty when it needs none.
 */
export function neededBy(
  view: ServedView,
  page: { contentTypeKey: string; values: unknown },
): NeededChange[] {
  const keys = new Set([normaliseUuid(page.contentTypeKey)])
  keys.add(typeTemplateKey(page.contentTypeKey))
  for (const m of JSON.stringify(page.values ?? []).matchAll(ELEMENT_KEY))
    keys.add(normaliseUuid(m[1] as string))
  const out = new Map<string, NeededChange>()
  for (const key of keys) {
    const item = view.pending.get(key)
    if (!item) continue
    for (const change of item.changes) {
      const entry = out.get(change.key) ?? { ...change, items: [] }
      if (!entry.items.some((i) => i.kind === item.kind && i.alias === item.alias))
        entry.items.push({ kind: item.kind, alias: item.alias })
      out.set(change.key, entry)
    }
  }
  return [...out.values()]
}

/**
 * Operations that change schema or code, refused outside a named workspace once anything is
 * reported. What no workspace takes is Main's, as moving a type in its tree is (story 1020).
 */
export function isSchemaWrite(operationId: string, method: string): boolean {
  if (method === 'GET' || !WORKSPACE_OPERATIONS.has(operationId)) return false
  if (/AvailableCompositions|QueryExecute/.test(operationId)) return false
  return /^(Post|Put|Delete|Patch)(DocumentType|MediaType|DataType|PartialView|Script|Stylesheet|Template)/.test(
    operationId,
  )
}

/** The refusal of a schema change outside a named workspace. */
export const schemaInWorkspace = (): Response =>
  problemResponse(
    problemDetails({
      title: 'Build this in a workspace',
      status: 409,
      detail:
        'Types, data types, templates, components, stylesheets and scripts are changed in a workspace here: open one to change them.',
    }),
  )

/** Operations whose answer offers types for a new page or Library item. */
export const OFFERS_TYPES: ReadonlySet<string> = new Set([
  'GetDocumentTypeAllowedAtRoot',
  'GetDocumentTypeByIdAllowedChildren',
  'GetDocumentTypeAllowedInLibrary',
])

/** The header the back office sends when someone is making content, rather than schema. */
export const PURPOSE_HEADER = 'crombolo-purpose'

type Json = Record<string, unknown>

/** An answer with what the served copy lacks taken out of what it offers. */
export async function withoutUnserved(
  response: Response,
  operationId: string,
  view: ServedView,
  makingContent: boolean,
): Promise<Response> {
  const types = OFFERS_TYPES.has(operationId)
  const typeDetail = makingContent && operationId === 'GetDocumentTypeById'
  const dataType = makingContent && operationId === 'GetDataTypeById'
  if (!response.ok || (!types && !typeDetail && !dataType)) return response
  const body = (await response.json()) as Json
  const hidden = (id: unknown) => typeof id === 'string' && view.hiddenTypes.has(normaliseUuid(id))
  if (types && Array.isArray(body.items)) {
    const items = (body.items as Json[]).filter((i) => !hidden(i.id))
    body.total = Math.max(
      0,
      Number(body.total ?? items.length) - (body.items.length - items.length),
    )
    body.items = items
  }
  if (typeDetail) {
    const template = (t: unknown) =>
      typeof (t as Json | null)?.id === 'string' &&
      view.hiddenTemplates.has(normaliseUuid((t as Json).id as string))
    if (Array.isArray(body.allowedTemplates))
      body.allowedTemplates = (body.allowedTemplates as unknown[]).filter((t) => !template(t))
    if (template(body.defaultTemplate)) body.defaultTemplate = null
  }
  if (dataType && Array.isArray(body.values))
    body.values = (body.values as Json[]).map((v) =>
      v.alias === 'blocks' && Array.isArray(v.value)
        ? {
            ...v,
            value: (v.value as Json[]).filter((b) => !hidden(b.contentElementTypeKey)),
          }
        : v,
    )
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(JSON.stringify(body), { status: response.status, headers })
}
