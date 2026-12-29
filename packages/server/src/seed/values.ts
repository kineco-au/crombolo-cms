/**
 * Values in the shorthand a person writes, both ways (stories 163, 253):
 * Markdown, paths and `{ type, alias, values }` blocks into each property
 * editor's stored shape, as `site apply` reads content files and the
 * `content` commands read `--set`; and stored values back into that shorthand,
 * as `content export` and `content show` write them.
 */
import {
  type Block,
  type BlockData,
  type BlockExpose,
  type BlockValue,
  blockPlaces,
  COMMERCE_COLLECTION_EDITOR,
  COMMERCE_PRODUCTS_EDITOR,
  type ContentTypeAggregate,
  dateFromText,
  editorAlias18,
  isBlockValue,
  normaliseUuid,
  ObjectTypes,
  readBlocks,
  readCollectionReference,
  readProductReferences,
  SINGLE_BLOCK_EDITOR_ALIAS,
  type SiteForm,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  isOfType,
  LanguageRepository,
  looksLikeKey,
  type NodeRefResolution,
  resolveNodeRef,
  typeShowsForm,
  type WorkspaceScope,
} from '@crombolo/data'
import { pickOf } from '../form-picks.ts'
import { blockKey, pickKey } from './keys.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)

/** A block's alias: a name a view or a command picks it out by (story 253). */
export const BLOCK_ALIAS = /^[A-Za-z][A-Za-z0-9_-]*$/

/** A field's value by name: `title`, `title#segment`, `title@environment`. */
export const fieldName = (alias: string, segment?: string | null, environment?: string | null) =>
  `${alias}${segment ? `#${segment}` : ''}${environment ? `@${environment}` : ''}`

export function readFieldName(named: string) {
  const [, alias = named, segment, environment] =
    /^([^#@]*)(?:#([^@]*))?(?:@(.*))?$/.exec(named) ?? []
  return { alias, segment: segment || null, environment }
}

/** A language's code, as a table of its values is named. */
export const LANGUAGE_CODE = /^[a-z]{2}(-[a-z]{2,4})?$/i

export type Converted = { ok: true; value: unknown } | { ok: false; message: string }
const fail = (message: string): Converted => ({ ok: false, message })

export interface PropertyEditor {
  editor: string
  variesByCulture: boolean
  /** A value per environment as well as a shared one (story 387). */
  variesByEnvironment?: boolean
  /** The data type's settings, by alias: a block list's `blocks`, say. */
  config: Record<string, unknown>
}

type TypeKind = 'document' | 'media' | 'member'

/** The site's types and their properties' editors, as a workspace has them, looked up once each. */
export function schemaLookup(db: Db, workspace?: WorkspaceScope) {
  const repos = {
    document: new ContentTypeRepository(db, { workspace }),
    media: new ContentTypeRepository(db, { kind: 'media', workspace }),
    member: new ContentTypeRepository(db, { kind: 'member', workspace }),
  }
  const dataTypes = new DataTypeRepository(db, { workspace })
  const types = new Map<string, ContentTypeAggregate | undefined>()
  const editors = new Map<string, Map<string, PropertyEditor>>()
  let languages: Promise<Map<string, string>> | undefined
  return {
    repos,
    /** The site's own spelling of a language's code. */
    async language(iso: string) {
      languages ??= new LanguageRepository(db)
        .all()
        .then((all) => new Map(all.map((l) => [l.isoCode.toLowerCase(), l.isoCode])))
      return (await languages).get(iso.toLowerCase())
    },
    async typeOf(kind: TypeKind, alias: string) {
      const key = `${kind}:${alias.toLowerCase()}`
      if (!types.has(key)) types.set(key, await repos[kind].byAlias(alias))
      return types.get(key)
    },
    async typeByKey(kind: TypeKind, typeKey: string) {
      return repos[kind].byKey(normaliseUuid(typeKey))
    },
    async editorsOf(
      kind: TypeKind,
      type: Pick<ContentTypeAggregate, 'key'>,
    ): Promise<Map<string, PropertyEditor>> {
      const cached = editors.get(type.key)
      if (cached) return cached
      const properties = await repos[kind].resolveProperties(type.key)
      const byKey = new Map(
        (await dataTypes.byKeys(properties.map((p) => p.dataTypeKey))).map((d) => [d.key, d]),
      )
      const out = new Map<string, PropertyEditor>()
      for (const property of properties) {
        const dataType = byKey.get(property.dataTypeKey)
        if (dataType)
          out.set(property.alias, {
            editor: dataType.editorAlias,
            variesByCulture: property.variesByCulture,
            ...(property.variesByEnvironment ? { variesByEnvironment: true } : {}),
            config: Object.fromEntries(dataType.values.map((v) => [v.alias, v.value])),
          })
      }
      editors.set(type.key, out)
      return out
    },
  }
}

export type SchemaLookup = ReturnType<typeof schemaLookup>

/** What a value's paths name: pages, media and Library elements. */
export interface ValueRefs {
  content(ref: string, why: string): Promise<string | undefined>
  media(ref: string, why: string): Promise<{ key: string; typeAlias: string } | undefined>
  library(ref: string, why: string): Promise<string | undefined>
  /** A form picker's value: the path of a Library element that shows a form, or a form's alias or key (story 242). */
  form(ref: string, why: string): Promise<string | undefined>
  /** A link's path as media, before it is tried as a page. */
  linkedMedia(ref: string): Promise<string | undefined>
}

const OBJECT_TYPES = {
  content: ObjectTypes.Document,
  library: ObjectTypes.Element,
  media: ObjectTypes.Media,
} as const

/** What a value's paths name, in this site's database, a workspace's own among them. */
export function siteValueRefs(
  db: Db,
  workspace?: number,
  /** The forms there are, where a form picker may be written. */
  forms?: () => Promise<readonly SiteForm[]>,
  /** How a path or key is found, where not everything may be (story 831). */
  resolve: (types: readonly string[], ref: string) => Promise<NodeRefResolution> = (types, ref) =>
    resolveNodeRef(db, types, ref, workspace),
): ValueRefs {
  const keyOf = async (ref: string, kind: keyof typeof OBJECT_TYPES) => {
    const resolved = await resolve([OBJECT_TYPES[kind]], ref)
    return resolved.ok && isOfType(resolved.node, OBJECT_TYPES[kind], workspace)
      ? resolved.node.key
      : undefined
  }
  return {
    content: (ref) => keyOf(ref, 'content'),
    library: (ref) => keyOf(ref, 'library'),
    // A Library element that shows a form, by its path or key, or a form by its alias.
    async form(ref) {
      if (looksLikeKey(ref)) return normaliseUuid(ref)
      const alias = async () => (forms ? pickOf(await forms(), ref) : ref)
      const key = await keyOf(ref, 'library')
      if (!key) return alias()
      const rows = await db.q
        .selectFrom('node as n')
        .innerJoin('content as c', 'c.node_id', 'n.id')
        .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
        .innerJoin('node as t', 't.id', 'ct.node_id')
        .select('t.unique_id')
        .where('n.unique_id', '=', key)
        .execute()
      const [type] = rows
      return type && (await typeShowsForm(db, String(type.unique_id))) ? key : alias()
    },
    linkedMedia: (ref) => keyOf(ref, 'media'),
    async media(ref) {
      const key = await keyOf(ref, 'media')
      if (!key) return undefined
      const rows = await db.q
        .selectFrom('node as n')
        .innerJoin('content as c', 'c.node_id', 'n.id')
        .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
        .select('ct.alias')
        .where('n.unique_id', '=', key)
        .execute()
      return { key, typeAlias: rows[0] ? String(rows[0].alias) : 'Image' }
    },
  }
}

const TEXTUAL = new Set([
  'Umbraco.TextBox',
  'Umbraco.TextArea',
  'Umbraco.RichText',
  'Umbraco.TinyMCE',
])

/**
 * A value as typed after `--set alias=`: text as it is for a text or rich text
 * property, JSON where it reads as JSON for the rest (`true`, `3`,
 * `["/a", "/b"]`), and the text itself otherwise, such as a path.
 */
export function typedValue(editor: string, text: string): unknown {
  if (TEXTUAL.has(editor)) return text
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** The shorthand into each editor's stored shape. */
export function valueWriter(lookup: SchemaLookup, refs: ValueRefs) {
  const trimPath = (ref: string) => ref.replace(/^\/+|\/+$/g, '')

  /** Rich text: Markdown by default, `{ html = … }` as written; links to content paths become local links. */
  const richText = async (raw: unknown, why: string): Promise<Converted> => {
    let html: string
    // HTML is taken exactly as written; only Markdown's links are made local.
    if (isRecord(raw) && typeof raw.html === 'string')
      return { ok: true, value: { markup: raw.html, blocks: null } }
    if (typeof raw === 'string') html = Bun.markdown.html(raw)
    else if (isRecord(raw) && typeof raw.markdown === 'string')
      html = Bun.markdown.html(raw.markdown)
    else if (isRecord(raw) && 'markup' in raw) return { ok: true, value: raw }
    else return fail('rich text is Markdown, or { html = "…" }')
    const links = [...html.matchAll(/href="(\/[^"#?]*)"/g)]
    for (const [whole, path] of links) {
      const key = await refs.content(path as string, why)
      if (key) html = html.replace(whole, `href="/{localLink:${key}}"`)
    }
    return { ok: true, value: { markup: html, blocks: null } }
  }

  const element = async (
    entry: Record<string, unknown>,
    owner: string,
    where: string,
    what: string,
  ): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; message: string }> => {
    const type =
      typeof entry.type === 'string' ? await lookup.typeOf('document', entry.type) : undefined
    if (!type?.isElement)
      return {
        ok: false,
        message:
          typeof entry.type === 'string'
            ? `${what}: there is no element type "${entry.type}"`
            : `${what} has no type`,
      }
    const key =
      typeof entry.key === 'string' && looksLikeKey(entry.key)
        ? normaliseUuid(entry.key)
        : blockKey(owner, where)
    const values = await elementValues(type, entry.values, owner, where, entry.languages)
    if (!values.ok) return { ok: false, message: `${what}: ${values.message}` }
    return { ok: true, data: { key, contentTypeKey: type.key, values: values.value } }
  }

  /**
   * Blocks from their shorthand: a list of `{ type, alias, values, settings }`,
   * a grid block's `areas` as `[{ key, blocks = [ … ] }]`, and a Single Block's one
   * block as a table (story 345). `showIn` lists the languages one shows in, where not in all
   * (story 983). A value already in the stored shape passes.
   */
  const blocks = async (
    editor: string,
    raw: unknown,
    owner: string,
    where: string,
  ): Promise<Converted> => {
    const single = editor === SINGLE_BLOCK_EDITOR_ALIAS
    if (isRecord(raw) && 'layout' in raw) return { ok: true, value: raw }
    if (single && isRecord(raw)) raw = [raw]
    if (single && (raw === null || raw === undefined)) raw = []
    if (!Array.isArray(raw)) {
      return fail(
        single
          ? 'a Single Block is one { type = "<element alias>", values = { … } }'
          : 'blocks are a list of { type = "<element alias>", values = { … } }',
      )
    }
    if (single && raw.length > 1) return fail('a Single Block holds one block')
    const contentData: unknown[] = []
    const settingsData: unknown[] = []
    const expose: BlockExpose[] = []
    let somewhere = false
    /** What is wrong with where a block shows, if anything is. */
    const shows = async (contentKey: string, showIn: unknown): Promise<string | undefined> => {
      if (showIn === undefined) {
        expose.push({ contentKey, culture: null, segment: null })
        return undefined
      }
      if (!Array.isArray(showIn) || showIn.some((each) => typeof each !== 'string'))
        return 'showIn is a list of languages'
      somewhere = true
      for (const each of showIn as string[]) {
        const culture = await lookup.language(each)
        if (!culture) return `there is no language "${each}" here`
        expose.push({ contentKey, culture, segment: null })
      }
      return undefined
    }
    const entries = async (
      list: unknown[],
      path: string,
      label: string,
    ): Promise<Record<string, unknown>[] | string> => {
      const layout: Record<string, unknown>[] = []
      const aliases = new Set<string>()
      for (const [index, entry] of list.entries()) {
        const name = `${label}${index + 1}`
        if (!isRecord(entry)) return `block ${name} has no type`
        const content = await element(entry, owner, `${path}/${index}`, `block ${name}`)
        if (!content.ok) return content.message
        contentData.push(content.data)
        const wrong = await shows(content.data.key as string, entry.showIn)
        if (wrong) return `block ${name}: ${wrong}`
        const item: Record<string, unknown> = { contentKey: content.data.key }
        if (entry.alias !== undefined) {
          if (typeof entry.alias !== 'string' || !BLOCK_ALIAS.test(entry.alias))
            return `block ${name}: an alias is letters, digits, - and _, starting with a letter`
          if (aliases.has(entry.alias.toLowerCase()))
            return `two blocks are called "${entry.alias}"`
          aliases.add(entry.alias.toLowerCase())
          item.alias = entry.alias
        }
        if (isRecord(entry.settings)) {
          const settings = await element(
            entry.settings,
            owner,
            `${path}/${index}/settings`,
            `block ${name} settings`,
          )
          if (!settings.ok) return settings.message
          settingsData.push(settings.data)
          item.settingsKey = settings.data.key
        }
        if (editor === 'Umbraco.BlockGrid') {
          item.columnSpan = typeof entry.columns === 'number' ? entry.columns : 12
          item.rowSpan = typeof entry.rows === 'number' ? entry.rows : 1
          const areas: unknown[] = []
          for (const [a, area] of (Array.isArray(entry.areas) ? entry.areas : []).entries()) {
            // An area already in the stored shape, as older files have it, passes.
            if (!isRecord(area) || !Array.isArray(area.blocks)) {
              areas.push(area)
              continue
            }
            const items = await entries(
              area.blocks,
              `${path}/${index}/areas/${a}`,
              `${name}.${String(area.key ?? a + 1)}.`,
            )
            if (typeof items === 'string') return items
            areas.push({ key: area.key, items })
          }
          item.areas = areas
        }
        layout.push(item)
      }
      return layout
    }
    const layout = await entries(raw, where, '')
    if (typeof layout === 'string') return fail(layout)
    return {
      ok: true,
      value: {
        layout: { [editor]: layout },
        contentData,
        settingsData,
        ...(somewhere ? { expose } : {}),
      },
    }
  }

  const elementValues = async (
    type: ContentTypeAggregate,
    raw: unknown = {},
    owner: string,
    where: string,
    /** Story 983: each language's own values. */
    languages: unknown = {},
  ): Promise<Converted> => {
    if (!isRecord(languages)) return fail('languages is a table')
    if (!isRecord(raw)) return fail('values is a table')
    const editors = await lookup.editorsOf('document', type)
    const out: Array<{ alias: string; culture?: string; editorAlias: string; value: unknown }> = []
    const read = async (
      table: Record<string, unknown>,
      culture?: string,
    ): Promise<string | undefined> => {
      for (const [alias, value] of Object.entries(table)) {
        const property = editors.get(alias)
        if (!property) return `"${type.alias}" has no property "${alias}"`
        const at = culture ? `${where}/${culture}/${alias}` : `${where}/${alias}`
        const converted = await convert(property.editor, value, owner, at)
        if (!converted.ok) return `${alias}: ${converted.message}`
        out.push({
          alias,
          ...(culture ? { culture } : {}),
          // A block keeps 18.2's names for its editors, as those saved before 277 do (story 630).
          editorAlias: editorAlias18(property.editor),
          value: converted.value,
        })
      }
      return undefined
    }
    const wrong = await read(raw)
    if (wrong) return fail(wrong)
    for (const [iso, own] of Object.entries(languages)) {
      const culture = await lookup.language(iso)
      if (!culture) return fail(`there is no language "${iso}" here`)
      if (!isRecord(own)) return fail(`languages: ${iso} is a table`)
      const wrong = await read(own, culture)
      if (wrong) return fail(wrong)
    }
    return { ok: true, value: out }
  }

  const list = (raw: unknown) => (Array.isArray(raw) ? raw : [raw])

  const convert = async (
    editor: string,
    raw: unknown,
    owner: string,
    where: string,
  ): Promise<Converted> => {
    const why = `named by a value in ${where}`
    switch (editor) {
      case 'Umbraco.TextBox':
      case 'Umbraco.TextArea':
        return typeof raw === 'string' || typeof raw === 'number'
          ? { ok: true, value: String(raw) }
          : fail('a text value is a string')
      case 'Umbraco.RichText':
      case 'Umbraco.TinyMCE':
        return richText(raw, why)
      case 'Umbraco.TrueFalse':
        return typeof raw === 'boolean'
          ? { ok: true, value: raw }
          : fail('a toggle is true or false')
      case 'Umbraco.Integer':
      case 'Umbraco.Decimal':
      case 'Umbraco.Slider':
      case 'Umbraco.Slider.Range':
        return typeof raw === 'number' ? { ok: true, value: raw } : fail('a number is a number')
      case 'Umbraco.DateTime':
      case 'Umbraco.DateTimeWithTimeZone': {
        const text = typeof raw === 'string' ? raw : undefined
        const at = text === undefined ? undefined : dateFromText(text)
        if (text === undefined || !at) return fail('a date is an ISO 8601 string')
        // A date picker stores Umbraco's wall clock, as a save does, so a seed
        // exported and applied again is unchanged; one with a zone keeps ISO.
        return {
          ok: true,
          value:
            editor === 'Umbraco.DateTime' ? at.toISOString().slice(0, 19).replace('T', ' ') : text,
        }
      }
      case 'Umbraco.Tags':
        return list(raw).every((tag) => typeof tag === 'string')
          ? { ok: true, value: list(raw) }
          : fail('tags are a list of strings')
      case 'Umbraco.ContentPicker': {
        if (typeof raw !== 'string') return fail('a content picker takes a content path')
        const key = await refs.content(raw, why)
        return key
          ? { ok: true, value: `umb://document/${key.replaceAll('-', '')}` }
          : fail(`"${raw}" is not a page in the content files or on the site`)
      }
      case 'Umbraco.DocumentPicker.Multiple': {
        const keys: string[] = []
        for (const ref of list(raw)) {
          if (typeof ref !== 'string') return fail('a document picker takes content paths')
          const key = await refs.content(ref, why)
          if (!key) return fail(`"${ref}" is not a page in the content files or on the site`)
          keys.push(key)
        }
        return { ok: true, value: keys }
      }
      case 'Umbraco.MediaPicker3':
      case 'Umbraco.MediaPicker.Single': {
        if (isRecord(raw) || (Array.isArray(raw) && raw.some(isRecord)))
          return { ok: true, value: raw }
        const picks: unknown[] = []
        for (const ref of list(raw)) {
          if (typeof ref !== 'string') return fail('a media picker takes media paths')
          const media = await refs.media(ref, why)
          if (!media) return fail(`"${ref}" is not media in the content files or on the site`)
          picks.push({
            key: pickKey(media.key),
            mediaKey: media.key,
            mediaTypeAlias: media.typeAlias,
            crops: [],
            focalPoint: null,
          })
        }
        return { ok: true, value: picks }
      }
      case 'Umbraco.ElementPicker': {
        const keys: string[] = []
        for (const ref of list(raw)) {
          if (typeof ref !== 'string') return fail('an element picker takes Library paths')
          const key = await refs.library(ref, why)
          if (!key)
            return fail(`"${ref}" is not a Library element in the content files or on the site`)
          keys.push(key)
        }
        return { ok: true, value: keys }
      }
      // Story 566: a handle, a list of them, or references as stored.
      case COMMERCE_PRODUCTS_EDITOR: {
        const items = list(raw)
        const picks = readProductReferences(items)
        return picks.length === items.length
          ? { ok: true, value: picks }
          : fail('a product picker takes handles, or { handle, id }')
      }
      case COMMERCE_COLLECTION_EDITOR: {
        const pick = readCollectionReference(raw)
        return pick ? { ok: true, value: pick } : fail('a collection picker takes a handle')
      }
      case 'Crombolo.FormPicker': {
        if (typeof raw !== 'string')
          return fail(
            "a form picker takes a form's alias, or the path of a Library element that shows one",
          )
        const key = await refs.form(raw, why)
        if (!key)
          return fail(
            `"${raw}" is not a form, or a Library element that shows one, in the content files or on the site`,
          )
        return { ok: true, value: key }
      }
      case 'Umbraco.MultiUrlPicker':
      case 'Umbraco.UrlPicker.Single': {
        const links: unknown[] = []
        for (const entry of list(raw)) {
          const link = typeof entry === 'string' ? { path: entry } : entry
          if (!isRecord(link))
            return fail('a link is a path, a URL, or { path | url, name, target }')
          // A link as the editor stores it, as `content export` writes one.
          if ('unique' in link || 'type' in link) {
            links.push(link)
            continue
          }
          const target = typeof link.target === 'string' ? link.target : null
          const url = typeof link.url === 'string' ? link.url : undefined
          const path = typeof link.path === 'string' ? link.path : undefined
          if (path && /^[a-z]+:\/\//i.test(path)) {
            links.push({
              unique: null,
              type: 'external',
              name: link.name ?? path,
              target,
              url: path,
            })
            continue
          }
          if (url) {
            links.push({ unique: null, type: 'external', name: link.name ?? url, target, url })
            continue
          }
          if (!path) return fail('a link needs a path or a url')
          const media = await refs.linkedMedia(trimPath(path))
          const key = media ?? (await refs.content(path, why))
          if (!key)
            return fail(`"${path}" is not a page or media in the content files or on the site`)
          links.push({
            unique: key,
            type: media ? 'media' : 'document',
            name: typeof link.name === 'string' ? link.name : '',
            target,
          })
        }
        return { ok: true, value: links }
      }
      case 'Umbraco.BlockList':
      case 'Umbraco.BlockGrid':
      case SINGLE_BLOCK_EDITOR_ALIAS:
        return blocks(editor, raw, owner, where)
      default:
        return { ok: true, value: raw }
    }
  }

  return { convert, elementValues }
}

const PICKER = /^umb:\/\/document\/([0-9a-f]{32})$/i
const dashed = (hex: string) =>
  `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`

export type PathKind = 'content' | 'library' | 'media'

/**
 * Each editor's stored shape back into the shorthand, where `where` names the
 * path a key has; a value with no plain shorthand stays as it is stored.
 */
export function shorthandReader(
  lookup: SchemaLookup,
  aliasOf: (typeKey: string) => Promise<string>,
  where: (key: string, kind: PathKind) => string | undefined | Promise<string | undefined>,
) {
  const shorthand = async (editor: string, value: unknown): Promise<unknown> => {
    switch (editor) {
      case 'Umbraco.RichText':
      case 'Umbraco.TinyMCE':
        return isRecord(value) && typeof value.markup === 'string' && value.blocks == null
          ? { html: value.markup }
          : value
      case 'Umbraco.ContentPicker': {
        const picked = typeof value === 'string' ? PICKER.exec(value) : null
        if (!picked) return value
        const key = dashed((picked[1] as string).toLowerCase())
        const path = await where(key, 'content')
        return path ? `/${path}` : key
      }
      case 'Umbraco.MediaPicker3':
      case 'Umbraco.MediaPicker.Single': {
        if (!Array.isArray(value)) return value
        const paths = await Promise.all(
          value.map((pick) =>
            isRecord(pick) &&
            typeof pick.mediaKey === 'string' &&
            pick.key === pickKey(pick.mediaKey) &&
            Array.isArray(pick.crops) &&
            pick.crops.length === 0 &&
            pick.focalPoint == null
              ? where(pick.mediaKey, 'media')
              : undefined,
          ),
        )
        if (paths.length === 0 || paths.some((p) => p === undefined)) return value
        const full = paths.map((p) => `/${p}`)
        return full.length === 1 ? full[0] : full
      }
      case 'Umbraco.DocumentPicker.Multiple': {
        if (!Array.isArray(value)) return value
        return Promise.all(
          value.map(async (key) => {
            const path = typeof key === 'string' ? await where(key, 'content') : undefined
            return path ? `/${path}` : key
          }),
        )
      }
      case 'Umbraco.ElementPicker': {
        if (!Array.isArray(value)) return value
        const paths = await Promise.all(
          value.map((key) => (typeof key === 'string' ? where(key, 'library') : undefined)),
        )
        if (paths.length === 0 || paths.some((p) => p === undefined)) return value
        return paths.length === 1 ? paths[0] : paths
      }
      case 'Crombolo.FormPicker': {
        // A form's alias names nothing in the Library, and Postgres refuses it as a key.
        if (typeof value !== 'string' || !looksLikeKey(value)) return value
        return (await where(value, 'library')) ?? value
      }
      case 'Umbraco.MultiUrlPicker':
      case 'Umbraco.UrlPicker.Single': {
        if (!Array.isArray(value)) return value
        const out: unknown[] = []
        for (const link of value) out.push(await linkShorthand(link))
        return out
      }
      case 'Umbraco.BlockList':
      case 'Umbraco.BlockGrid':
      case SINGLE_BLOCK_EDITOR_ALIAS:
        return blocks(editor, value)
      default:
        return value
    }
  }

  const linkShorthand = async (link: unknown): Promise<unknown> => {
    if (!isRecord(link)) return link
    const target = link.target ?? null
    if (
      link.type === 'document' &&
      typeof link.unique === 'string' &&
      target === null &&
      !link.url &&
      !link.queryString
    ) {
      const path = await where(link.unique, 'content')
      if (path && (link.name === '' || link.name == null)) return `/${path}`
      if (path && typeof link.name === 'string') return { path: `/${path}`, name: link.name }
    }
    if (link.type === 'external' && typeof link.url === 'string' && target === null)
      return { url: link.url, name: link.name ?? link.url }
    return link
  }

  /**
   * Blocks as `{ type, alias, key, showIn, values, languages, settings }`, read through `readBlocks`
   * (story 345): a grid block's areas as `[{ key, blocks }]`, and a Single Block as
   * its one block, or nothing. A value whose blocks cannot all be said that way
   * stays as it is stored.
   */
  const blocks = async (editor: string, value: unknown): Promise<unknown> => {
    if (!isBlockValue(value)) return value
    const stored = (typeof value === 'string' ? JSON.parse(value) : value) as BlockValue
    const say = async (list: Block[]): Promise<unknown[] | undefined> => {
      const out: unknown[] = []
      for (const { layout, content, settings, areas } of list) {
        if (!content || typeof content.contentTypeKey !== 'string') return undefined
        const showIn = blockPlaces(stored, content as BlockData)
        const said = await elementValues(content as unknown as Record<string, unknown>)
        // Neither names a segment: a list that has one is written as it is stored.
        if (!said || showIn?.some((e) => e.segment)) return undefined
        const entry: Record<string, unknown> = {
          type: await aliasOf(content.contentTypeKey),
          ...(typeof layout.alias === 'string' ? { alias: layout.alias } : {}),
          key: layout.contentKey,
          ...(showIn ? { showIn: showIn.map((e) => e.culture) } : {}),
          ...said,
        }
        if (typeof layout.settingsKey === 'string') {
          if (!settings || typeof settings.contentTypeKey !== 'string') return undefined
          const own = await elementValues(settings as unknown as Record<string, unknown>)
          if (!own) return undefined
          entry.settings = {
            type: await aliasOf(settings.contentTypeKey),
            key: layout.settingsKey,
            ...own,
          }
        }
        if (editor === 'Umbraco.BlockGrid') {
          entry.columns = layout.columnSpan
          entry.rows = layout.rowSpan
          if (areas.length > 0) {
            const said: unknown[] = []
            for (const area of areas) {
              const inner = await say(area.blocks)
              if (!inner) return undefined
              said.push({ key: area.key, blocks: inner })
            }
            entry.areas = said
          }
        }
        out.push(entry)
      }
      return out
    }
    const said = await say(readBlocks(value, editor))
    if (!said) return value
    return editor === SINGLE_BLOCK_EDITOR_ALIAS ? (said[0] ?? null) : said
  }

  const elementValues = async (data: Record<string, unknown>) => {
    const editors = await lookup.editorsOf('document', {
      key: normaliseUuid(String(data.contentTypeKey)),
    })
    const values: Record<string, unknown> = {}
    const languages: Record<string, Record<string, unknown>> = {}
    for (const v of (data.values as unknown[] | undefined) ?? []) {
      if (!isRecord(v) || typeof v.alias !== 'string') continue
      if (v.segment) return undefined
      const editor = editors.get(v.alias)?.editor
      const value = editor ? await shorthand(editor, v.value) : v.value
      if (typeof v.culture !== 'string' || !v.culture) values[v.alias] = value
      else {
        languages[v.culture] ??= {}
        ;(languages[v.culture] as Record<string, unknown>)[v.alias] = value
      }
    }
    return { values, ...(Object.keys(languages).length > 0 ? { languages } : {}) }
  }

  return { shorthand }
}
