/**
 * Files into the media library and back out of it (story 845), as `media import` and
 * `media export` do on this site's database and through the remote protocol: one folder or
 * file at a time, for an actor, held to what the back office holds them to. A file is read
 * as a stream, never whole. docs/remote-protocol.md, "Files in and out of the media library".
 */
import { extname } from 'node:path'
import type { Actor, MediaOperations, Refusal } from '@crombolo/content'
import {
  DEFAULT_UPLOAD_SETTINGS,
  type DocumentAggregate,
  type DocumentValue,
  isUploadAllowed,
  mediaEdit,
  mediaFiles,
  normaliseUuid,
  ObjectTypes,
  SystemNodes,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  followingState,
  IMAGE_ALT_TEXT_ALIAS,
  LanguageRepository,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { createMediaPort } from './adapters/media.ts'
import { type MediaFileStore, safeFileName } from './media-files.ts'
import {
  checkMediaDetails,
  editorsOf,
  type FocalPoint,
  MediaLibraryError,
  mediaLanguage,
  mediaNode,
  mediaPaging,
  mediaPrincipal,
} from './media-library.ts'
import { type StoredFile, streamOf } from './media-store.ts'
import { languageInName } from './seed/media-files.ts'

const NO_FOLDER_TYPE = 'This site has no media folder type to import into.'

/** Where an import writes: Main, or a workspace with its own operations. */
export interface ImportPlace {
  db: Db
  media: MediaOperations
  files: MediaFileStore
  workspace?: number
  /** The largest file taken, in bytes. */
  maxBytes?: number
  /** Whether an item may go where its type is not allowed, as on this site's own command line. */
  anyPlace?: boolean
}

/** The folder something goes in: its key, or null for the top. */
export interface ImportInto {
  parent: string | null
  /** Dry runs only: it goes below a folder not made yet, itself to go in `parent`. */
  below?: boolean
}

export interface ImportStart {
  /** The folder imported into; null for the top. */
  parent: string | null
  culture: string | null
  /** The site's languages, which a file may be named for. */
  languages: string[]
}

export interface ImportFile extends ImportInto {
  /** The item's name in the library. */
  name: string
  /** The file's own name, which says its type. */
  fileName: string
  size: number
  culture: string | null
  alt?: string
  focal?: FocalPoint
  /** How messages name it: its path in the folder imported. */
  shown: string
  dryRun?: boolean
}

export interface FileImported {
  action: 'created' | 'skipped' | 'updated' | 'differs' | 'unsupported' | 'too-large'
  /** The media type's name. */
  type?: string
  /** Its key, for a file made as one. */
  typeKey?: string
  /** Nothing is written yet: the file itself is needed. */
  send?: true
}

/** A name for an item or a folder: one part of a path, not a hidden one. Pure. */
export const isImportName = (name: string): boolean =>
  name.trim() !== '' &&
  name.length <= 255 &&
  !name.startsWith('.') &&
  ![...name].some((c) => c === '/' || c === '\\' || c < ' ' || c === '\u007f')

function checkName(name: string): void {
  if (!isImportName(name))
    throw new MediaLibraryError('usage', `${JSON.stringify(name)} can't be a name in the library.`)
}

const failed = (refusal: Refusal, shown?: string): MediaLibraryError =>
  new MediaLibraryError(
    refusal.kind === 'covered' || refusal.kind === 'forbidden'
      ? refusal.kind
      : refusal.kind === 'notFound'
        ? 'not_found'
        : 'refused',
    shown === undefined || refusal.kind === 'covered'
      ? refusal.reason
      : `${shown} was not imported. ${refusal.reason}`,
  )

/**
 * Refuses a new file that would be made as another media type than one like it was, put in the same
 * place earlier in the import: the type was changed or removed meanwhile (story 1074).
 */
export function lastingMediaTypes() {
  const made = new Map<string, { key: string; name: string }>()
  return (
    asked: ImportInto & Pick<ImportFile, 'fileName' | 'shown'>,
    type: { key: string; name: string } | undefined,
  ): void => {
    const like = JSON.stringify([
      asked.parent,
      // On a dry run, a folder not made yet has the parent of the one it would be in.
      asked.below === true,
      extname(asked.fileName).toLowerCase(),
    ])
    const was = made.get(like)
    if (!was) {
      if (type) made.set(like, type)
    } else if (was.key !== type?.key)
      throw new MediaLibraryError(
        'refused',
        `${asked.shown} was not imported. The media type "${was.name}", which others like it were made as, was changed or removed while the import ran.`,
      )
  }
}

/** A stored file's hash, read as it is hashed. */
export async function hashOfStored(file: StoredFile): Promise<string> {
  const hash = new Bun.CryptoHasher('sha256')
  for await (const chunk of streamOf(file)) hash.update(chunk)
  return hash.digest('hex')
}

export function createMediaImport(place: ImportPlace, actor: Actor) {
  const { db, media, files, workspace } = place
  const nodes = new NodeRepository(db, { workspace })
  const port = createMediaPort(db, { workspace })
  let opened: Promise<DocumentRepository> | undefined
  const documents = () => {
    opened ??= followingState(db).then(
      (nodeState) => new DocumentRepository(db, { kind: 'media', workspace, nodeState }),
    )
    return opened
  }
  const folderTypeOf = async () => {
    const types = await port.folderTypes()
    const type = types.find((t) => t.name === 'Folder') ?? types[0]
    if (!type) throw new MediaLibraryError('refused', NO_FOLDER_TYPE)
    return type
  }
  const lasting = lastingMediaTypes()
  let folderType: ReturnType<typeof folderTypeOf> | undefined
  const folders = () => {
    folderType ??= folderTypeOf()
    return folderType
  }
  type FileType = { key: string; name: string; matched: boolean }
  const typesFor = new Map<string, FileType[]>()
  const mediaTypes = new ContentTypeRepository(db, { kind: 'media' })
  const allowedBelow = new Map<string, Promise<Set<string>>>()
  let readAt: string | undefined
  /** The types are read again once one was saved: an import may outlast them (story 1074). */
  const typesAsNow = async () => {
    const { id, version, revision, hash } = await currentSchemaState(db)
    const now = [id, version, revision, hash].join()
    if (now === readAt) return
    readAt = now
    folderType = undefined
    typesFor.clear()
    allowedBelow.clear()
  }
  /** Whether a type may go at the top, or in a folder, one not made yet included. */
  const allowedIn = async (into: ImportInto, type: string): Promise<boolean> => {
    if (into.parent === null && !into.below)
      return (await mediaTypes.byKey(type))?.allowedAsRoot === true
    const folder = into.below
      ? (await folders()).key
      : (await (await documents()).byKey(into.parent as string))?.contentTypeKey
    if (!folder) return true
    const allowed =
      allowedBelow.get(folder) ??
      mediaTypes
        .byKey(folder)
        .then(
          (found) =>
            new Set(found?.allowedContentTypes.map((c) => normaliseUuid(c.contentTypeKey))),
        )
    allowedBelow.set(folder, allowed)
    return (await allowed).has(normaliseUuid(type))
  }
  /**
   * The type a file is made as, one allowed where it goes before one that is not, or that of
   * the item it goes in, where that takes it.
   */
  const typeForFile = async (extension: string, into: ImportInto, own?: string) => {
    const types = typesFor.get(extension) ?? (await port.typesForExtension(extension))
    typesFor.set(extension, types)
    if (own) return types.find((t) => normaliseUuid(t.key) === normaliseUuid(own))
    const matched = types.filter((t) => t.matched)
    const takes = matched.length > 0 ? matched : types
    for (const type of takes) if (await allowedIn(into, type.key)) return type
    return takes[0]
  }

  const folderAt = async (key: string | null): Promise<NodeRow | null> =>
    key === null ? null : mediaNode(db, actor, key, workspace)
  const childCalled = async (parent: NodeRow | null, name: string) =>
    (
      await nodes.childrenNamed(
        parent?.id ?? SystemNodes.Root,
        [ObjectTypes.Media],
        name,
        workspace,
      )
    ).findLast((node) => node.text === name)
  const holdsFile = async (node: NodeRow) => {
    const doc = await (await documents()).byKey(node.key)
    return doc !== undefined && (await editorsOf(db, doc.contentTypeKey)).has('umbracoFile')
  }
  const notAFolder = (shown: string) =>
    new MediaLibraryError('refused', `${shown} is a file, not a folder.`)

  const folderInput = async (into: ImportInto, name: string) => ({
    contentTypeKey: (await folders()).key,
    parentKey: into.parent,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })

  /** Saves what differs on an item already here, in one language. */
  const saveItem = async (
    doc: DocumentAggregate,
    asked: ImportFile,
    given: boolean,
    bytes: Blob | undefined,
  ): Promise<Pick<FileImported, 'action' | 'send'>> => {
    const main = asked.culture ?? doc.languages?.default
    const held = doc.languages
      ? doc.values.filter((v) => v.culture === null || v.culture === main)
      : doc.values
    const edited: Record<string, unknown> = {}
    if (
      asked.alt !== undefined &&
      held.find((v) => v.alias === IMAGE_ALT_TEXT_ALIAS)?.value !== asked.alt
    )
      edited[IMAGE_ALT_TEXT_ALIAS] = asked.alt
    const file = held.find((v) => v.alias === 'umbracoFile')?.value as {
      focalPoint?: FocalPoint
    } | null
    const { focal } = asked
    const upload = crypto.randomUUID()
    if (given)
      edited.umbracoFile = { temporaryFileId: upload, ...(focal ? { focalPoint: focal } : {}) }
    else if (
      focal &&
      file &&
      (file.focalPoint?.left !== focal.left || file.focalPoint?.top !== focal.top)
    )
      edited.umbracoFile = { ...file, focalPoint: focal }
    if (Object.keys(edited).length === 0) return { action: 'skipped' }
    const input = {
      contentTypeKey: doc.contentTypeKey,
      parentKey: doc.parentKey,
      ...mediaEdit(doc, asked.culture, { values: edited }),
    }
    if (given && tooLarge(asked.size)) return { action: 'too-large' }
    if (asked.dryRun || (given && !bytes)) {
      const checked = await media.checkSave(actor, doc.key, input)
      if (!checked.ok) throw failed(checked, asked.shown)
      return { action: 'updated', ...(asked.dryRun ? {} : { send: true }) }
    }
    const save = () => media.save(actor, doc.key, input)
    const saved = await (given && bytes ? uploaded(upload, asked, bytes, save) : save())
    if (!saved.ok) throw failed(saved, asked.shown)
    return { action: 'updated' }
  }

  const tooLarge = (size: number) => place.maxBytes !== undefined && size > place.maxBytes

  /** Runs a write with a file waiting for it, which goes where the write did not take it. */
  const uploaded = async <T extends { ok: boolean }>(
    id: string,
    asked: ImportFile,
    bytes: Blob,
    write: () => Promise<T>,
  ): Promise<T> => {
    let taken = false
    try {
      await files.saveTemporary(id, new File([bytes], asked.fileName))
      const done = await write()
      taken = done.ok
      return done
    } finally {
      if (!taken) await files.deleteTemporary(id).catch(() => {})
    }
  }

  return {
    /** Where an import goes, refused before anything is sent where it may not go there. */
    async begin(asked: { under?: string; culture?: string; name: string }): Promise<ImportStart> {
      const under = asked.under ? await mediaNode(db, actor, asked.under, workspace) : null
      if (under && (await holdsFile(under))) throw notAFolder(asked.under as string)
      const culture = await mediaLanguage(db, asked.culture)
      const parent = under?.key ?? null
      const may = await media.checkCreate(actor, await folderInput({ parent }, asked.name))
      // Whether each thing may go in this folder is asked as it comes.
      if (!may.ok && may.kind !== 'invalid') throw failed(may)
      const languages = (await new LanguageRepository(db).all()).map((l) => l.isoCode)
      return { parent, culture, languages }
    },

    /** The folder of this name, made where there is none. Its key is null on a dry run. */
    async folder(
      asked: ImportInto & { name: string; shown: string; dryRun?: boolean },
    ): Promise<{ key: string | null; made: boolean }> {
      checkName(asked.name)
      await typesAsNow()
      const parent = await folderAt(asked.parent)
      const there = asked.below ? undefined : await childCalled(parent, asked.name)
      if (there) {
        if (await holdsFile(there)) throw notAFolder(asked.shown)
        return { key: there.key, made: false }
      }
      const input = await folderInput(asked, asked.name)
      if (asked.dryRun) {
        const checked = await media.checkCreate(actor, {
          ...input,
          anyPlace: place.anyPlace || asked.below,
        })
        if (!checked.ok) throw failed(checked, asked.shown)
        return { key: null, made: true }
      }
      const made = await media.create(actor, {
        key: crypto.randomUUID(),
        ...input,
        anyPlace: place.anyPlace,
      })
      if (!made.ok) throw failed(made, asked.shown)
      return { key: made.key, made: true }
    },

    /** The item a file named for a language is of, where one is beside it and varies. */
    async owner(
      asked: ImportInto & { name: string; beside: readonly string[] },
    ): Promise<{ owner: string; culture: string } | undefined> {
      const tag = languageInName(asked.name)
      if (!tag) return undefined
      const culture = await mediaLanguage(db, tag.culture).catch(() => null)
      if (!culture) return undefined
      const parent = await folderAt(asked.parent)
      const existing = asked.below
        ? []
        : await nodes.childNames(parent?.id ?? SystemNodes.Root, [ObjectTypes.Media], workspace)
      if (existing.includes(asked.name)) return undefined
      const stem = (each: string) => each.slice(0, each.length - extname(each).length)
      const beside = [...new Set([...asked.beside, ...existing])].filter((n) => n !== asked.name)
      const owners = beside.includes(tag.base)
        ? [tag.base]
        : beside.filter((each) => stem(each) === tag.stem)
      const [owner] = owners
      if (!owner || owners.length > 1) return undefined
      const node = existing.includes(owner) ? await childCalled(parent, owner) : undefined
      const repo = await documents()
      const found = node
        ? undefined
        : await typeForFile(extname(owner).slice(1).toLowerCase(), asked)
      const varies = node
        ? await repo.mediaTypeLanguages({ key: node.key })
        : found && (await repo.mediaTypeLanguages({ typeKey: found.key }))
      return varies ? { owner, culture } : undefined
    },

    /**
     * One file: left where its bytes are here already, or where they differ. `bytes` is the
     * file itself; without it, `send` says where it is needed. `hash` is asked only of a file
     * the size of the one here.
     */
    async file(
      asked: ImportFile,
      hash: () => Promise<string>,
      bytes?: Blob,
    ): Promise<FileImported> {
      checkName(asked.name)
      await typesAsNow()
      const fileName = safeFileName(asked.fileName)
      if (!isUploadAllowed(fileName, DEFAULT_UPLOAD_SETTINGS)) return { action: 'unsupported' }
      const parent = await folderAt(asked.parent)
      const repo = await documents()
      const there = asked.below ? undefined : await childCalled(parent, asked.name)
      const doc = there && (await repo.byKey(there.key))
      const { culture, shown } = asked
      const type = await typeForFile(
        extname(fileName).slice(1),
        asked,
        culture ? doc?.contentTypeKey : undefined,
      )
      if (!doc) lasting(asked, type)
      if (!type) return { action: 'unsupported' }
      if (culture && !(await repo.mediaTypeLanguages({ typeKey: type.key })))
        throw new MediaLibraryError(
          'refused',
          `${shown} ${doc ? 'is' : 'would be'} a ${type.name}, which does not vary by language.`,
        )
      await checkMediaDetails(db, type, shown, asked, true)
      if (doc) {
        const src = mediaFiles(doc.values).find(
          (f) => f.culture === null || f.culture === (culture ?? doc.languages?.default),
        )?.src
        const given = culture !== null && !src
        const stored = src ? await files.open(src) : undefined
        const same = stored?.size === asked.size && (await hashOfStored(stored)) === (await hash())
        if (!same && !given) return { action: 'differs', type: type.name }
        return { type: type.name, ...(await saveItem(doc, asked, given, bytes)) }
      }
      if (asked.below && !place.anyPlace && !(await allowedIn(asked, type.key)))
        throw new MediaLibraryError(
          'refused',
          `${shown} was not imported. "${type.name}" isn't allowed under "${(await folders()).name}".`,
        )
      if (tooLarge(asked.size)) return { action: 'too-large', type: type.name }
      const upload = crypto.randomUUID()
      const at = (alias: string, value: unknown): DocumentValue => ({
        alias,
        culture,
        segment: null,
        value,
      })
      const as = { type: type.name, typeKey: type.key }
      const input = {
        contentTypeKey: type.key,
        parentKey: asked.parent,
        values: [
          at('umbracoFile', {
            temporaryFileId: upload,
            ...(asked.focal ? { focalPoint: asked.focal } : {}),
          }),
          ...(asked.alt === undefined ? [] : [at(IMAGE_ALT_TEXT_ALIAS, asked.alt)]),
        ],
        variants: [{ culture, segment: null, name: asked.name }],
      }
      if (asked.dryRun || !bytes) {
        const checked = await media.checkCreate(actor, {
          ...input,
          anyPlace: place.anyPlace || asked.below,
        })
        if (!checked.ok) throw failed(checked, shown)
        return { action: 'created', ...as, ...(asked.dryRun ? {} : { send: true }) }
      }
      const made = await uploaded(upload, asked, bytes, () =>
        media.create(actor, { key: crypto.randomUUID(), ...input, anyPlace: place.anyPlace }),
      )
      if (!made.ok) throw failed(made, shown)
      return { action: 'created', ...as }
    },
  }
}

export type MediaImport = ReturnType<typeof createMediaImport>

/** One item or folder as an export reads it: its files by language, or none for a folder. */
export interface ExportEntry {
  key: string
  name: string
  /** The language its plain file name is for; null where it is the same in every one. */
  main: string | null
  files: Array<{ culture: string | null; extension: string }>
}

export interface ExportPage {
  total: number
  /** The language asked for, as the site codes it. */
  culture: string | null
  items: ExportEntry[]
}

/** The files of an item an export takes: those of the languages it is in. */
const exported = (doc: DocumentAggregate | undefined) =>
  (doc ? mediaFiles(doc.values) : []).filter(
    (f) => f.culture === null || doc?.languages?.names[f.culture],
  )

const documentsOf = async (db: Db) => {
  const { version, revision } = await currentSchemaState(db)
  return new DocumentRepository(db, { kind: 'media', nodeState: { version, revision } })
}

/** The media folders a person starts at, none below another. */
async function startFolders(db: Db, keys: readonly string[]): Promise<NodeRow[]> {
  const found = (await new NodeRepository(db).byKeys(keys)).filter(
    (node) => node.objectType === ObjectTypes.Media && !node.trashed,
  )
  return found
    .filter((node) => !found.some((above) => node.path.startsWith(`${above.path},`)))
    .sort((a, b) => a.id - b.id)
}

/**
 * What an export writes, a page at a time: the item `item` names, what is directly in the
 * folder `under`, or, with neither, the top of the library as the actor sees it.
 */
export async function exportPage(
  db: Db,
  actor: Actor,
  asked: { item?: string; under?: string; culture?: string; skip?: number; take?: number },
): Promise<ExportPage> {
  const { skip, take } = mediaPaging(asked.skip, asked.take)
  const culture = await mediaLanguage(db, asked.culture)
  const nodes = new NodeRepository(db)
  const start = mediaPrincipal(actor)?.startNodes.media
  const listed = async (): Promise<{ total: number; items: NodeRow[] }> => {
    if (asked.item) return { total: 1, items: [await mediaNode(db, actor, asked.item)] }
    if (!asked.under && start && !start.root) {
      const roots = await startFolders(db, start.keys)
      return { total: roots.length, items: roots.slice(skip, skip + take) }
    }
    const parent = asked.under ? await mediaNode(db, actor, asked.under) : undefined
    return nodes.children(parent?.id ?? SystemNodes.Root, ObjectTypes.Media, skip, take)
  }
  const page = await listed()
  const repo = await documentsOf(db)
  const items: ExportEntry[] = []
  for (const node of page.items) {
    const doc = await repo.byKey(node.key)
    items.push({
      key: node.key,
      name: node.text ?? node.key,
      main: doc?.languages?.default ?? null,
      files: exported(doc).map(({ culture, src }) => ({ culture, extension: extname(src) })),
    })
  }
  return { total: page.total, culture, items }
}

/** An item's file in a language, null for the one every language shares; undefined where the store has none. */
export async function exportedFile(
  db: Db,
  files: MediaFileStore,
  actor: Actor,
  key: string,
  culture: string | null,
): Promise<StoredFile | undefined> {
  const node = await mediaNode(db, actor, key)
  const doc = await (await documentsOf(db)).byKey(node.key)
  const src = exported(doc).find((f) => f.culture === culture)?.src
  return src ? files.open(src) : undefined
}
