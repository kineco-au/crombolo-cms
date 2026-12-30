/**
 * Content already in a site, written out as content files (stories 163, 164,
 * 167), so an existing site can keep its content as files. Pages go to
 * `content/pages/`, Library elements to `content/library/`, and media, files and
 * all, to `content/media/`.
 *
 * Values are written in the shorthand `site apply` reads back — rich text as
 * `{ html }`, pickers and links as paths to what the export carries, blocks as
 * `{ type, key, values }` — and in their editor's stored shape where there is
 * none. A node keeps its key in its file wherever it is not the one its path
 * would derive, so a round trip names the same nodes.
 */
import { extname, resolve, sep } from 'node:path'
import {
  blocksCompared,
  type DocumentAggregate,
  fileAddress,
  isNamed,
  normaliseUuid,
  ObjectTypes,
  SYSTEM_MEDIA_TYPE_KEYS,
  sameValue,
} from '@crombolo/core'
import {
  currentSchemaState,
  type Db,
  DocumentRepository,
  DomainRepository,
  LanguageRepository,
  looksLikeKey,
  MediaAccessRepository,
  NodeRepository,
  type NodeRow,
  PublicAccessRepository,
  RedirectRepository,
} from '@crombolo/data'
import {
  builtInDefinitions,
  type ContentFileKind,
  type ContentPlaces,
  printContentFile,
} from '@crombolo/schema'
import { mediaAccessOf } from '@crombolo/transfer'
import { createMediaPort } from '../adapters/media.ts'
import type { MediaFileStore } from '../media-files.ts'
import { heldFiles, type LeftFile, tidyHeld, WrittenFiles } from './held-files.ts'
import { seedKey } from './keys.ts'
import { FILE_PROPERTIES, languageFileName, languageInName } from './media-files.ts'
import {
  CONTENT_FILES_DIR,
  FOLDER_FILE,
  KIND_DIRS,
  kindDir,
  nameFromSegment,
  type SeedKind,
} from './read.ts'
import { fieldName, schemaLookup, shorthandReader, valueWriter } from './values.ts'

/** A URL segment from a name: `About us` → `about-us`. */
export const segmentOf = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item'

/** A media file or folder name as it can sit on disk: never `.` or `..`. */
const fileName = (name: string) => {
  const safe = name.replace(/[/\\:*?"<>|]+/g, '-').trim()
  return !safe || /^\.+$/.test(safe) ? 'item' : safe
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

interface LanguageFile {
  culture: string | null
  src: string
  focalPoint?: unknown
}

/** An item's files as they are written: one with no language in its name, and one for each with. */
interface MediaFiles {
  /** The file name the item's own comes from, with no language in it. */
  base: string
  plain?: LanguageFile | undefined
  tagged: LanguageFile[]
}

const nameFrom = (path: string) => path.split('/').at(-1) as string

const taggedName = (name: string, file: LanguageFile) =>
  languageFileName(name, file.culture as string, extname(file.src))

/**
 * An item's files, or none for a folder. One of several takes no language in its name only
 * where it is the default's and each language has a file, so the names say whose it is. Pure.
 */
function filesOf(
  item: Pick<DocumentAggregate, 'values' | 'variants'>,
  main: string | undefined,
): MediaFiles | undefined {
  const named = item.variants.flatMap((v) => (v.culture && isNamed(v.name) ? v.culture : []))
  const files = item.values.flatMap((v): LanguageFile[] => {
    const src = v.alias === 'umbracoFile' ? fileAddress(v.value) : null
    if (!src || (v.culture !== null && !named.includes(v.culture))) return []
    const focalPoint = isRecord(v.value) ? (v.value.focalPoint ?? undefined) : undefined
    return [{ culture: v.culture, src, focalPoint }]
  })
  const shared = files.find((f) => f.culture === null)
  if (shared) return { base: nameFrom(shared.src), plain: shared, tagged: [] }
  const [first] = files
  if (!first) return undefined
  const own = files.find((f) => f.culture === main)
  const plain = files.length === named.length ? own : undefined
  const from = own ?? first
  const name = languageInName(nameFrom(from.src))
  return {
    base: name && name.culture === from.culture ? name.base : nameFrom(from.src),
    plain,
    tagged: files.filter((f) => f !== plain),
  }
}

export interface SeedExportOptions {
  /** The pages to export, each with every page below it. */
  pages: readonly NodeRow[]
  /** Whether whoever asks may open a page; one they may not is left out with those below it. */
  opens?: (page: NodeRow) => Promise<boolean>
  /** The pages are all the site has, so that a file of any other is one too many (story 1110). */
  everyPage?: boolean
  /** Every Library element too. */
  library?: boolean
  /** Every media item too, with its file. */
  media?: boolean
  /** Where media files are read from; media is exported without files when absent. */
  files?: MediaFileStore
  /**
   * Where the site keeps each type and form, for the files to import it (story 504);
   * the package's own types only when absent.
   */
  typescript?: ContentPlaces
}

export interface SeedExportResult {
  written: string[]
  /** Those written files whose page or Library item has unpublished edits, left out. */
  leftOut: string[]
  /** What each file can't say of its item, which the site has and a site made from it won't. */
  unsaid: Array<{ file: string; what: string[] }>
  /** How many pages were left out as ones they may not open, not counting those below them. */
  withheld: number
  /** Content files taken away, as what they are of is elsewhere now or gone (story 1110). */
  removed: string[]
  /** Those it found and left, and why. */
  left: LeftFile[]
}

export async function exportSeed(
  db: Db,
  siteDir: string,
  options: SeedExportOptions,
): Promise<SeedExportResult> {
  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }
  const repos = {
    content: new DocumentRepository(db, { nodeState }),
    library: new DocumentRepository(db, { nodeState, kind: 'element' }),
    media: new DocumentRepository(db, { nodeState, kind: 'media' }),
  }
  const nodes = new NodeRepository(db)

  const typeAliases = new Map<string, string>()
  const aliasOf = async (typeKey: string) => {
    const key = normaliseUuid(typeKey)
    if (!typeAliases.has(key)) {
      const rows = await db.q
        .selectFrom('node as n')
        .innerJoin('content_type as ct', 'ct.node_id', 'n.id')
        .select('ct.alias')
        .where('n.unique_id', '=', key)
        .execute()
      typeAliases.set(key, rows[0] ? String(rows[0].alias) : typeKey)
    }
    return typeAliases.get(key) as string
  }
  const lookup = schemaLookup(db)
  const editorsOf = async (typeKey: string, media = false) =>
    new Map(
      [
        ...(await lookup.editorsOf(media ? 'media' : 'document', { key: normaliseUuid(typeKey) })),
      ].map(([alias, p]) => [alias, p.editor]),
    )

  // --------------------------------------------------- every node's place
  type Kind = 'content' | 'library' | 'media'
  type Entry = { kind: Kind; node: NodeRow; path: string; order: number }
  const entries: Entry[] = []
  const pathOf = new Map<string, { kind: Kind; path: string }>()
  const taken = new Set<string>()
  /** Names in a folder without their extensions: those in use, and those one item alone may use. */
  const stems = { used: new Set<string>(), own: new Set<string>() }
  /** `files` are the names an item's files take under a name (story 581). */
  const place = (
    kind: Kind,
    node: NodeRow,
    parent: string | null,
    order: number,
    base: string,
    files: (name: string) => string[] = (name) => [name],
  ) => {
    const dot = kind === 'media' ? base.lastIndexOf('.') : -1
    const at = (name: string) => `${kind}/${parent ? `${parent}/` : ''}${name}`
    const stem = (each: string) => at(each.slice(0, each.length - extname(each).length))
    // Files of one item that differ in extension are told from another's by the name before it.
    const mixed = new Set(files(base).map(extname)).size > 1
    const clashes = (name: string) =>
      files(name).some((each) => taken.has(at(each))) ||
      (kind === 'media' && (stems.own.has(stem(name)) || (mixed && stems.used.has(stem(name)))))
    let name = base
    for (let n = 2; clashes(name); n++)
      name = dot > 0 ? `${base.slice(0, dot)}-${n}${base.slice(dot)}` : `${base}-${n}`
    const path = parent ? `${parent}/${name}` : name
    for (const each of files(name)) taken.add(at(each))
    stems.used.add(stem(name))
    if (mixed) stems.own.add(stem(name))
    pathOf.set(normaliseUuid(node.key), { kind, path })
    entries.push({ kind, node, path, order })
    return path
  }
  const withheld: NodeRow[] = []
  const walkPages = async (node: NodeRow, parent: string | null, order: number) => {
    if (options.opens && !(await options.opens(node))) {
      withheld.push(node)
      return
    }
    const path = place('content', node, parent, order, segmentOf(node.text ?? node.key))
    const children = await nodes.children(node.id, ObjectTypes.Document, 0, Number.MAX_SAFE_INTEGER)
    for (const [index, child] of children.items.entries()) await walkPages(child, path, index)
  }
  for (const [index, root] of options.pages.entries()) await walkPages(root, null, index)

  /** Library folders, which are directories rather than files (story 242). */
  const libraryFolders = new Set<string>()
  if (options.library) {
    const walkLibrary = async (parentId: number, parent: string | null) => {
      const folders = await nodes.children(
        parentId,
        ObjectTypes.ElementContainer,
        0,
        Number.MAX_SAFE_INTEGER,
      )
      for (const [index, folder] of folders.items.entries()) {
        libraryFolders.add(folder.key)
        const path = place('library', folder, parent, index, segmentOf(folder.text ?? folder.key))
        await walkLibrary(folder.id, path)
      }
      const elements = await nodes.children(
        parentId,
        ObjectTypes.Element,
        0,
        Number.MAX_SAFE_INTEGER,
      )
      for (const [index, element] of elements.items.entries())
        place('library', element, parent, index, segmentOf(element.text ?? element.key))
    }
    await walkLibrary(-1, null)
  }

  const mediaFile = new Map<string, MediaFiles>()
  const main = (await new LanguageRepository(db).all()).find((l) => l.isDefault)?.isoCode
  if (options.media) {
    const walkMedia = async (parentId: number, parent: string | null) => {
      const children = await nodes.children(parentId, ObjectTypes.Media, 0, Number.MAX_SAFE_INTEGER)
      for (const [index, child] of children.items.entries()) {
        const item = await repos.media.byKey(child.key)
        const files = item && filesOf(item, main)
        if (files) mediaFile.set(child.key, files)
        const base = fileName(files ? files.base : (child.text ?? child.key))
        const path = place('media', child, parent, index, base, (name) =>
          files ? [name, ...files.tagged.map((f) => taggedName(name, f))] : [name],
        )
        if (!files) await walkMedia(child.id, path)
      }
    }
    await walkMedia(-1, null)
  }

  const where = (key: string, kind: Kind) => {
    const found = pathOf.get(normaliseUuid(key))
    return found && found.kind === kind ? found.path : undefined
  }

  // -------------------------------------------------- values, as shorthand
  const { shorthand } = shorthandReader(lookup, aliasOf, where)
  const keyAt = new Map(
    [...pathOf].map(([key, { kind, path }]) => [`${kind}/${path}`.toLowerCase(), key]),
  )
  const keyFor = (kind: Kind) => async (ref: string) =>
    looksLikeKey(ref)
      ? normaliseUuid(ref)
      : keyAt.get(`${kind}/${ref.replace(/^\/+/, '')}`.toLowerCase())
  // What reads the files back, so that each value is known to come back as it is (story 983).
  const { convert } = valueWriter(lookup, {
    content: keyFor('content'),
    library: keyFor('library'),
    form: async (ref) => (await keyFor('library')(ref)) ?? ref,
    linkedMedia: keyFor('media'),
    media: async (ref) => {
      const key = await keyFor('media')(ref)
      const type = key && (await repos.media.byKey(key))?.contentTypeKey
      return key ? { key, typeAlias: type ? await aliasOf(type) : 'Image' } : undefined
    },
  })
  /** A value in shorthand where that is read back as the same, else as it is stored; or neither. */
  const saying = async (editor: string, value: unknown, owner: string, alias: string) => {
    const said = await shorthand(editor, value)
    const back = await convert(editor, said, owner, alias)
    const alike = (read: typeof back) =>
      read.ok && sameValue(blocksCompared(read.value), blocksCompared(value))
    if (alike(back)) return { value: said }
    const stored = await convert(editor, value, owner, alias)
    if (alike(stored)) return { value }
    return back.ok ? { value: said } : undefined
  }

  // --------------------------------------------------------- the files
  const written: string[] = []
  const held = await heldFiles(db, siteDir)
  /** Items whose file couldn't be read, which keep those they have. */
  const unread = new Set<string>()
  const leftOut: string[] = []
  const unsaid: SeedExportResult['unsaid'] = []
  const cannotSay = (relative: string, what: readonly string[]) => {
    if (what.length > 0)
      unsaid.push({ file: `${CONTENT_FILES_DIR}/${placed(relative)}`, what: [...new Set(what)] })
  }
  const seedRoot = resolve(siteDir, CONTENT_FILES_DIR)
  const onDisk = new WrittenFiles(seedRoot)
  // `<kind>/<path>` to its file: pages under `content/pages`, and so on.
  const placed = (relative: string) => {
    const [kind, ...rest] = relative.split('/')
    return `${KIND_DIRS[kind as SeedKind] ?? kind}/${rest.join('/')}`
  }
  const under = (relative: string) => {
    const file = resolve(seedRoot, placed(relative))
    if (!file.startsWith(seedRoot + sep))
      throw new Error(`Refusing to write ${relative} outside the content files.`)
    return file
  }
  const write = (relative: string, text: string) => {
    onDisk.file(under(relative), text)
    written.push(`${CONTENT_FILES_DIR}/${placed(relative)}`)
  }
  const places = options.typescript ?? { fileOf: () => undefined, builtIns: builtInDefinitions() }
  const writeTs = (relative: string, kind: ContentFileKind, data: Record<string, unknown>) =>
    write(relative, printContentFile(under(relative), kind, data, places))
  /** The values as a TypeScript file holds them: a language's own under its code. */
  const valueData = async (
    values: ReadonlyArray<{
      alias: string
      culture: string | null
      segment: string | null
      environment?: string | null
      value: unknown
    }>,
    editors: ReadonlyMap<string, string>,
    owner: string,
    missed: string[],
  ) => {
    const out: Record<string, unknown> = {}
    for (const v of values) {
      if (v.value === null || v.value === undefined) continue
      const editor = editors.get(v.alias)
      // A field its type no longer has.
      if (editor === undefined) continue
      const said = v.segment?.includes('@')
        ? undefined
        : await saying(editor, v.value, owner, v.alias)
      const named = fieldName(v.alias, v.segment, v.environment)
      if (!said) {
        if (v.value !== '') missed.push(`"${named}"${v.culture ? ` (${v.culture})` : ''}`)
        continue
      }
      const { value } = said
      if (v.culture === null) out[named] = value
      else {
        const own = (out[v.culture] as Record<string, unknown> | undefined) ?? {}
        own[named] = value
        out[v.culture] = own
      }
    }
    return Object.keys(out).length > 0 ? { values: out } : {}
  }

  const media = createMediaPort(db, { nodeState })
  /** A media item's type where its extension would give another, and a file can name it. */
  const typeToSay = async (key: string, path: string) => {
    const choices = await media.typesForExtension(extname(path))
    const given = choices.find((c) => c.matched) ?? choices[0]
    if (given && normaliseUuid(given.key) === normaliseUuid(key)) return undefined
    const alias = await aliasOf(key)
    return places.fileOf('media', alias) || places.builtIns.get(alias) === 'media'
      ? alias
      : undefined
  }

  const access = new PublicAccessRepository(db)
  const mediaAccess = new MediaAccessRepository(db)
  const redirects = new RedirectRepository(db)
  const domains = new DomainRepository(db)
  /** What an item has besides its fields, which no content file holds. */
  const besides = async (kind: Kind, node: NodeRow): Promise<string[]> => {
    if (kind === 'media') {
      const limits = mediaAccessOf(
        await mediaAccess.byNodeKey(node.key),
        await mediaAccess.itemAccess(node.key),
      )
      return limits ? ['who may see it'] : []
    }
    const what: string[] = []
    if ((await repos[kind].schedules(node.key)).length > 0)
      what.push('when it goes live or comes down')
    if (kind === 'library') return what
    if (await access.ruleOfNode(node.id)) what.push('who may see it')
    if ((await domains.forNode(node.id)).domains.length > 0) what.push('its hostnames')
    if ((await redirects.byDocument(node.key, { take: 1 })).items.length > 0)
      what.push('the addresses that lead to it')
    return what
  }

  /** The folders whose order among what is beside them their names don't give. */
  const outOfOrder = new Set<string>()
  const beside = new Map<string, Entry[]>()
  for (const entry of entries) {
    if (entry.kind === 'content') continue
    if (entry.kind === 'library' && !libraryFolders.has(entry.node.key)) continue
    const at = `${entry.kind}/${entry.path.split('/').slice(0, -1).join('/')}`
    beside.set(at, [...(beside.get(at) ?? []), entry])
  }
  for (const group of beside.values()) {
    const isFolder = (e: Entry) => e.kind === 'library' || !mediaFile.has(e.node.key)
    const name = (e: Entry) => e.node.text ?? ''
    // Without one, a folder comes after what has one, by its name.
    const settled = group.every((entry, i) => {
      const last = group[i - 1]
      return (
        !last || !isFolder(last) || (isFolder(entry) && name(last).localeCompare(name(entry)) <= 0)
      )
    })
    if (!settled) for (const entry of group) if (isFolder(entry)) outOfOrder.add(entry.node.key)
  }

  for (const { kind, node, path, order } of entries) {
    const derived = seedKey(`${kind}/${path}`)
    if (kind === 'library' && libraryFolders.has(node.key)) {
      // A folder is its directory; `.folder.ts` only for what the directory can't say.
      onDisk.folder(under(`library/${path}`))
      const segment = path.split('/').at(-1) as string
      const own = {
        ...(normaliseUuid(node.key) !== derived ? { key: node.key } : {}),
        ...((node.text ?? '') !== nameFromSegment(segment) ? { name: node.text ?? '' } : {}),
        ...(outOfOrder.has(node.key) ? { order } : {}),
      }
      if (Object.keys(own).length > 0) writeTs(`library/${path}/${FOLDER_FILE}`, 'folder', own)
      continue
    }
    const saved = await repos[kind].byKey(node.key)
    // What is live, where any of it is: edits still unpublished stay on the site (story 795).
    const live = kind === 'media' ? undefined : await repos[kind].byKeyLive(node.key)
    const doc = live ?? saved
    const missed: string[] = []
    if (kind === 'media') {
      const files = mediaFile.get(node.key)
      if (!files) {
        // A folder: its directory says it, unless it has a name, key or order of its own.
        onDisk.folder(under(`media/${path}`))
        const relative = `media/${path}/${FOLDER_FILE}`
        const plain =
          !doc || normaliseUuid(doc.contentTypeKey) === normaliseUuid(SYSTEM_MEDIA_TYPE_KEYS.Folder)
        const alias = plain ? undefined : await aliasOf(doc.contentTypeKey)
        const typed =
          alias && (places.fileOf('media', alias) || places.builtIns.get(alias) === 'media')
        if (alias && !typed) missed.push('its media type')
        const values = doc
          ? await valueData(doc.values, await editorsOf(doc.contentTypeKey, true), node.key, missed)
          : {}
        const byLanguage = doc?.variants.filter((v) => v.culture !== null && isNamed(v.name)) ?? []
        const own = {
          ...(normaliseUuid(node.key) !== derived ? { key: node.key } : {}),
          ...(byLanguage.length > 0
            ? { name: Object.fromEntries(byLanguage.map((v) => [v.culture as string, v.name])) }
            : (node.text ?? '') !== nameFrom(path)
              ? { name: node.text ?? '' }
              : {}),
          ...(outOfOrder.has(node.key) ? { order } : {}),
        }
        if (typed || 'values' in values)
          writeTs(relative, 'media', { ...(typed ? { type: alias } : {}), ...own, ...values })
        else if (Object.keys(own).length > 0) writeTs(relative, 'folder', own)
        cannotSay(`media/${path}`, [...(await besides(kind, node)), ...missed])
        continue
      }
      const folder = path.slice(0, path.length - nameFrom(path).length)
      const stored = []
      for (const { name, src } of [
        ...(files.plain ? [{ name: nameFrom(path), src: files.plain.src }] : []),
        ...files.tagged.map((f) => ({ name: taggedName(nameFrom(path), f), src: f.src })),
      ]) {
        const file = await options.files?.open(src)
        if (file) stored.push({ name, file })
        else unread.add(node.key)
      }
      const at = held.places.get(node.key)
      if (unread.has(node.key) && at && at !== `media/${path}`) continue
      for (const { name, file } of stored) {
        onDisk.file(under(`media/${folder}${name}`), await file.bytes())
        written.push(`${kindDir('media')}/${folder}${name}`)
      }
      // A sidecar only for what the file cannot say.
      const named = doc?.variants.filter((v) => v.culture !== null && isNamed(v.name)) ?? []
      const name = doc?.variants[0]?.name
      const points = [...(files.plain ? [files.plain] : []), ...files.tagged].flatMap((f) =>
        f.focalPoint ? [f] : [],
      )
      const focalPoint =
        points.length === 0
          ? undefined
          : points.length === 1 && points[0] === files.plain
            ? files.plain?.focalPoint
            : Object.fromEntries(points.map((f) => [f.culture as string, f.focalPoint]))
      const own = doc
        ? await valueData(
            doc.values.filter((v) => !FILE_PROPERTIES.has(v.alias)),
            await editorsOf(doc.contentTypeKey, true),
            node.key,
            missed,
          )
        : {}
      const alias = doc && (await typeToSay(doc.contentTypeKey, path))
      writeTs(`media/${path}.ts`, 'media', {
        ...(alias ? { type: alias } : {}),
        ...(normaliseUuid(node.key) !== derived ? { key: node.key } : {}),
        order,
        // Which language each file is in: another site's default may not be this one's.
        ...(named.length > 0
          ? { name: Object.fromEntries(named.map((v) => [v.culture as string, v.name])) }
          : name && name !== nameFrom(path)
            ? { name }
            : {}),
        ...(focalPoint ? { focalPoint } : {}),
        ...own,
      })
      cannotSay(`media/${path}.ts`, [...(await besides(kind, node)), ...missed])
      continue
    }

    if (!doc) continue
    const states = saved?.variants ?? []
    const on = states.filter(
      (v) => v.state === 'Published' || v.state === 'PublishedPendingChanges',
    )
    if (states.some((v) => v.state === 'PublishedPendingChanges'))
      leftOut.push(`${CONTENT_FILES_DIR}/${placed(`${kind}/${path}.ts`)}`)
    const invariantName = doc.variants.find((v) => v.culture === null)
    writeTs(`${kind}/${path}.ts`, kind === 'content' ? 'page' : 'element', {
      type: await aliasOf(doc.contentTypeKey),
      ...(normaliseUuid(node.key) !== derived ? { key: node.key } : {}),
      name: invariantName
        ? invariantName.name
        : Object.fromEntries(doc.variants.map((v) => [v.culture as string, v.name])),
      order,
      ...(on.length === 0
        ? { published: false }
        : on.length < states.length
          ? { published: on.map((v) => v.culture as string) }
          : {}),
      ...(await valueData(doc.values, await editorsOf(doc.contentTypeKey), node.key, missed)),
    })
    cannotSay(`${kind}/${path}.ts`, [...(await besides(kind, node)), ...missed])
  }
  const tidied = await tidyHeld(db, siteDir, held, {
    written: onDisk,
    paths: pathOf,
    unread,
    withheld,
    opens: options.opens,
    whole: new Set<SeedKind>([
      ...(options.everyPage ? (['content'] as const) : []),
      ...(options.library ? (['library'] as const) : []),
      ...(options.media ? (['media'] as const) : []),
    ]),
    roots: options.pages,
  })
  return { written, leftOut, unsaid, withheld: withheld.length, ...tidied }
}
