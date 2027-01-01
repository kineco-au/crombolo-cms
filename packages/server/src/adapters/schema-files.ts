/**
 * The backoffice writes schema files. A type's save lands in the database as
 * before and, when the files are writable, in the type's own file, changed in
 * place — the file the next boot will sync. docs/schema-as-code.md, "The
 * backoffice writes files".
 */

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { NewTypePlace, PortFailure } from '@crombolo/api-management/domain'
import { type ContentTypeAggregate, type DataTypeModel, reached } from '@crombolo/core'
import {
  afterCommit,
  type ContentTypeKind,
  currentSchemaState,
  type Db,
  Locks,
  updateSchemaStateHash,
  WorkspaceFileRepository,
  type WorkspaceScope,
  writingIn,
} from '@crombolo/data'
import {
  builtInDefinitions,
  type ChangeClass,
  CONTENT_TYPES_DIR,
  compositionType,
  DATA_TYPES_DIR,
  DEFINITION_EXTENSION,
  DEFINITION_HELPERS,
  type DefinedKind,
  type DefinitionChange,
  type DefinitionFileEdit,
  DefinitionWriteError,
  definitionAliasProblem,
  definitionEdits,
  definitionFileKey,
  definitionFileOf,
  exportSchemaSet,
  hashSchemaSet,
  holdingWhatChanges,
  type LoadedSchema,
  loadSchemaDirectory,
  MEDIA_TYPES_DIR,
  MEMBER_TYPES_DIR,
  mayName,
  newDefinitionEdit,
  newDefinitionFile,
  nextSchemaVersion,
  type SchemaSet,
  type SchemaTypeKind,
  type SchemaUrls,
  setupPaths,
  setupPlacesOf,
  siteFiles,
  validateSchemaSet,
  varyingField,
  writeSetup,
} from '@crombolo/schema'
import { type CromboloConfig, contentFilesLocked } from '../config.ts'
import { copyDefinitions, type DefinitionCopy } from '../definition-copy.ts'
import { type DiskWatch, folderPath, isSameFolder, nameAsAsked } from '../definition-folders.ts'
import {
  COMPONENTS_PREFIX,
  type DefinitionTree,
  isMainOnlyKey,
  withDefinitionTree,
  withMainOnly,
} from '../definition-tree.ts'
import { type ExtensionOffer, extensionFieldProblems, offerOf } from '../extension-offers.ts'
import {
  importRoots,
  type MovedFile,
  movedFiles,
  moveFiles,
  moveFolderFiles,
  movesUnder,
} from '../file-moves.ts'
import { wholeFolders } from '../import-finish.ts'
import { definitionsOut } from '../import-notes.ts'
import { finishWork, noteWork, type WorkHands } from '../journal.ts'
import { logger } from '../logging.ts'
import {
  type FilesDirs,
  filesHands,
  filesWaiting,
  finishEarlierFiles,
  MAIN_FILES,
  type MainFiles,
  mayWrite,
} from '../main-files.ts'
import { settingsAt } from '../mains-version.ts'
import { saidBeside } from '../said-beside.ts'
import { anythingScheduled, type FileWrite, filesInTheWay } from '../scheduled-in-main.ts'
import { FilesHeldBackError, filesHeldBack, mayWriteDefinitions } from '../schema-follow.ts'
import { publishSchema, type SchemaStore } from '../schema-store.ts'
import { TemplateRenameClash, templateRenameEdits } from '../type-template-rename.ts'
import { typesInMain, unfiledPlace, unfiledText } from '../unfiled-types.ts'
import { recordEdit } from './change-recording.ts'

export interface SchemaFiles extends DiskWatch {
  schemaDir: string
  /** Where the definitions kept beside their templates are; `components` beside `schemaDir` when not said. */
  componentsDir?: string
  writable: boolean
  /** Why it may not for now, where another server published what its files haven't got (story 1066). */
  held?(): string | undefined
  /** The folder of the site's other files; the one `schemaDir` is in when not said. */
  siteDir?: string
  /** What the extensions running here offer the site's forms (story 750). */
  offers?(): ExtensionOffer[]
  /** Whether the site's code is locked: a type kept in `components/` is code (story 505). */
  codeLocked?: boolean
  /**
   * Called after any write, so a shared schema store outlives this container.
   * Absent when the schema is a directory on disk, which needs no publishing.
   */
  onChanged?(): Promise<void>
  /** Puts in the files of an import left unfinished, or answers why it can't (story 1284). */
  earlierImport?(db: Db): Promise<string | undefined>
  /** That store. */
  store?: SchemaStore | undefined
}

/** A data type in the folder a new one was asked for in (story 525). */
function inFolder<T extends { folder?: string }>(model: T, place: NewTypePlace | undefined): T {
  const folder = place?.folder === undefined ? undefined : folderPath(place.folder)
  return folder === undefined ? model : { ...model, folder: folder || undefined }
}

/** A change with where a new type was asked for: its kind, and its folder on disk (story 523). */
function placed(
  change: DefinitionChange & { kind: SchemaTypeKind },
  place: NewTypePlace | undefined,
): DefinitionChange {
  if (!place) return change
  const folder = place.folder === undefined ? undefined : folderPath(place.folder)
  // The client calls whatever is no block or composition a page (story 747).
  const asForm = 'formType' in change.model && change.model.formType !== undefined
  return {
    ...change,
    model: folder === undefined ? change.model : { ...change.model, folder: folder || undefined },
    ...(change.kind === 'document' && place.kind && !asForm ? { as: place.kind } : {}),
  }
}

/** A folder of definitions renamed or moved, by its paths under its kind's own. */
export interface FolderMove {
  of: SchemaTypeKind | 'data'
  from: string
  to: string
}

export interface SchemaFileWriter {
  /** A read-only directory refuses the save before the database changes. */
  refuse(aggregate: { alias: string }): PortFailure | undefined
  /** Why a data type cannot be changed here; nothing refuses one today. */
  refuseDataType(alias: string): PortFailure | undefined
  /** Throws where a definition can't be changed in Main from this server for now. */
  assertNotHeld(): Promise<void>
  /**
   * Moves the site's schema version on by what the change costs the content,
   * before the database is written and while the two can still be compared.
   * `breaking` is a major: getting there converted data.
   */
  bumpVersion(classification: ChangeClass): Promise<void>
  /**
   * Writes the saved type canonically; an alias change removes the old file. A new one
   * goes where `place` says, of the kind it says (story 523).
   */
  write(
    aggregate: ContentTypeAggregate,
    previousAlias?: string,
    place?: NewTypePlace,
  ): Promise<void>
  remove(alias: string): Promise<void>
  /** Writes the saved data type; a new one goes in the folder `place` says (story 525). */
  writeDataType(model: DataTypeModel, place?: NewTypePlace): Promise<void>
  removeDataType(alias: string): Promise<void>
  writeLanguages(): Promise<void>
  /** The URL options in `schema.ts`, the version left as it is. */
  writeUrlOptions(urls: SchemaUrls): Promise<void>
  /**
   * After a move or a folder change: every file, from the database, where it differs, a type's
   * template beside it, recorded as the change of `by`. `folder` is the one renamed or moved,
   * taken with everything in it.
   */
  rewriteAll(by?: string, folder?: FolderMove): Promise<void>
  /** A type's or data type's file as the site has it, by its path in the site; undefined where none. */
  fileOf(kind: SchemaTypeKind | 'data', alias: string): { path: string; text: string } | undefined
}

/**
 * What is wrong with the definitions as the files would be written from the
 * database `db` sees. A save compares it before and after, inside its
 * transaction, and refuses what it adds, so a file is never left behind its row.
 */
export async function schemaProblems(db: Db, files: SchemaFiles): Promise<string[]> {
  if (!existsSync(files.schemaDir) || !files.writable) return []
  const set = await exportSchemaSet(db, loadSite(files).set.version)
  return [
    ...definitionProblems(set, files),
    ...definitionWriteProblems(files, set),
    ...(await formCompositionProblems(db, set, files)),
  ]
}

const definitionProblems = (set: SchemaSet, files: SchemaFiles): string[] =>
  [...validateSchemaSet(set), ...extensionFieldProblems(set, files.offers?.() ?? []).problems].map(
    (p) => `${p.file}${p.path ? ` (${p.path})` : ''}: ${p.message}`,
  )

/** The site's definitions as its files give them, from both folders. */
const loadSite = (files: SchemaFiles) =>
  loadSchemaDirectory(files.schemaDir, {
    componentsDir: files.componentsDir,
  })

/** Each content type's kind, as the files of the site, or of a workspace, define it (story 904). */
export async function contentTypeKinds(
  db: Db,
  files: SchemaFiles,
  workspace?: WorkspaceScope,
): Promise<Map<string, DefinedKind>> {
  return kindsIn(await loadedHere(db, files, workspace))
}

function kindsIn(loaded: LoadedSchema | undefined): Map<string, DefinedKind> {
  const kinds = builtInDefinitions()
  for (const { alias } of loaded?.set.contentTypes ?? []) {
    const kind = loaded?.definitions.get(loaded.files.get(alias) ?? '')?.kind
    if (kind) kinds.set(alias, kind)
  }
  return kinds
}

/** The definitions of the site, or of a workspace; undefined where the site keeps none. */
async function loadedHere(
  db: Db,
  files: SchemaFiles,
  workspace?: WorkspaceScope,
): Promise<LoadedSchema | undefined> {
  if (workspace) return workspaceTree(db, files, workspace, ({ loaded }) => loaded)
  return existsSync(files.schemaDir) ? loadSite(files) : undefined
}

/** Story 923: which compositions a save would refuse for a type that is, or isn't, these. */
export async function refusedCompositions(
  db: Db,
  files: SchemaFiles | undefined,
  workspace: WorkspaceScope | undefined,
  kind: ContentTypeKind,
  type: { isForm: boolean; varies: boolean },
): Promise<(alias: string) => boolean> {
  if (!files || (type.varies && !type.isForm)) return () => false
  const loaded = await loadedHere(db, files, workspace)
  const kinds = kindsIn(loaded)
  const lists = { document: 'contentTypes', media: 'mediaTypes', member: 'memberTypes' } as const
  const types = loaded?.set[lists[kind]] ?? []
  const byAlias = new Map(types.map((one) => [one.alias, one]))
  return (alias) =>
    (!type.varies && varyingField(alias, byAlias) !== undefined) ||
    (type.isForm && kinds.has(alias) && !mayName('form', 'composition', kinds.get(alias)))
}

/** Story 904: a form's type of a page or a block type, which its definition may not say. */
async function formCompositionProblems(
  db: Db,
  set: SchemaSet,
  files: SchemaFiles,
  workspace?: WorkspaceScope,
): Promise<string[]> {
  const composed = set.contentTypes.filter((t) => t.formType && t.compositions.length > 0)
  if (composed.length === 0) return []
  const kinds = await contentTypeKinds(db, files, workspace)
  return composed.flatMap((type) =>
    type.compositions
      .filter((alias) => kinds.has(alias) && !mayName('form', 'composition', kinds.get(alias)))
      .map(
        (alias) =>
          `"${type.name}" is a form's type, so it can be made from a composition but not from "${compositionType(set, alias)?.name ?? alias}"`,
      ),
  )
}

/** The folder a kind's definitions are kept in, with their own folders. */
export function definitionsRoot(
  files: Pick<SchemaFiles, 'schemaDir' | 'componentsDir'>,
  kind: SchemaTypeKind | 'data',
): string {
  const { componentsDir = componentsDirOf(files), schemaDir } = files
  if (kind === 'member') return join(schemaDir, MEMBER_TYPES_DIR)
  const dirs = { document: CONTENT_TYPES_DIR, media: MEDIA_TYPES_DIR, data: DATA_TYPES_DIR }
  return join(componentsDir, dirs[kind])
}

/** A definition's file in a tree, one that can't be read by its name alone (story 1285). */
function fileHere(
  tree: DefinitionTree,
  kind: SchemaTypeKind | 'data',
  alias: string,
): string | undefined {
  const read = definitionFileOf(tree.loaded, kind, alias)
  if (read) return read
  const root = definitionsRoot(tree.dirs, kind)
  return [...tree.files().keys()]
    .map(tree.fileOf)
    .find(
      (file) =>
        file.startsWith(`${root}${sep}`) && basename(file) === `${alias}${DEFINITION_EXTENSION}`,
    )
}

/** What is read of a tree, with the files that can't be by their names, so that a type may still name one. */
function withUnread({ loaded, files, fileOf, dirs }: DefinitionTree): DefinitionTree['loaded'] {
  const all = new Map(loaded.files)
  for (const kind of ['document', 'media', 'data'] as const) {
    const root = `${definitionsRoot(dirs, kind)}${sep}`
    for (const file of [...files().keys()].map(fileOf)) {
      if (!file.startsWith(root) || !file.endsWith(DEFINITION_EXTENSION)) continue
      const key = definitionFileKey(kind, basename(file, DEFINITION_EXTENSION))
      if (!loaded.definitions.has(file) && !all.has(key)) all.set(key, file)
    }
  }
  return { ...loaded, files: all }
}

const KINDS_SAID = (['page', 'block', 'composition', 'form'] as const).map(
  (kind) => [kind, new RegExp(`=\\s*${DEFINITION_HELPERS[kind]}\\s*\\(`)] as const,
)

/** A change to a type whose file can't be read, as the kind that file says it is. */
function asItWas(tree: DefinitionTree, change: DefinitionChange): DefinitionChange {
  if (change.kind !== 'document' || change.as) return change
  const file = fileHere(tree, 'document', change.previousAlias ?? change.model.alias)
  const text = file && readFileSync(file, 'utf8')
  const as = text && KINDS_SAID.find(([, said]) => said.test(text))?.[0]
  return as ? { ...change, as } : change
}

/** What is said where a file that can't be read is written over. */
export const writtenAfresh = (file: string): string =>
  `${file} couldn’t be read, so it was written again from what you saved. Any comments in it are gone.`

/** The definitions a workspace has, laid out as the site's are, for `use`. */
async function workspaceTree<T>(
  db: Db,
  files: SchemaFiles,
  workspace: WorkspaceScope,
  use: (tree: DefinitionTree) => T,
): Promise<T> {
  const componentsDir = componentsDirOf(files)
  const own = await new WorkspaceFileRepository(db).files(workspace.id)
  return withDefinitionTree(
    withMainOnly(
      new Map(
        [...own].filter(
          ([key]) => key.startsWith(WORKSPACE_SCHEMA_PREFIX) || key.startsWith(COMPONENTS_PREFIX),
        ),
      ),
      files.schemaDir,
      componentsDir,
    ),
    { siteDir: dirname(files.schemaDir), schemaDir: files.schemaDir, componentsDir },
    use,
  )
}

/** What moved among the definitions, templates and settings, by its key in the site; content files are not Main's record. */
export function recorded(files: SchemaFiles, moved: readonly MovedFile[]): MovedFile[] {
  const at = [
    [componentsDirOf(files), 'components'],
    [files.schemaDir, 'schema'],
  ] as const
  return moved.flatMap((file) => {
    const root = at.find(([dir]) => file.path.startsWith(`${dir}${sep}`))
    if (!root) return []
    return [{ ...file, path: `${root[1]}/${relative(root[0], file.path).split(sep).join('/')}` }]
  })
}

/** Every type and data type of a set, as the change that would write it. */
function definitionChanges(set: SchemaSet): DefinitionChange[] {
  return [
    ...set.contentTypes.map((model) => ({ kind: 'document' as const, model })),
    ...(set.mediaTypes ?? []).map((model) => ({ kind: 'media' as const, model })),
    ...(set.memberTypes ?? []).map((model) => ({ kind: 'member' as const, model })),
    ...set.dataTypes.map((model) => ({ kind: 'data' as const, model })),
  ]
}

export const componentsDirOf = (files: Pick<SchemaFiles, 'schemaDir' | 'componentsDir'>) =>
  files.componentsDir ?? join(dirname(files.schemaDir), 'components')

/**
 * Where the site's code is locked, no type is changed nor a new one written: every type is
 * kept in `components/`, with the site's code (stories 505, 527).
 */
function codeLockedRefusal(files: SchemaFiles): PortFailure | undefined {
  if (!files.codeLocked || !existsSync(files.schemaDir)) return undefined
  return {
    ok: false,
    status: 409,
    reason: "This type is kept with the site's code, which can't be changed on this site.",
  }
}

/** What would stop a definition being written as the database has it: a setting its kind cannot hold. */
function definitionWriteProblems(files: SchemaFiles, set: SchemaSet): string[] {
  const loaded = loadSite(files)
  const problems: string[] = []
  for (const change of definitionChanges(set)) {
    try {
      definitionEdits(loaded, loaded.dirs, change)
    } catch (error) {
      if (!(error instanceof DefinitionWriteError)) throw error
      problems.push(error.message)
    }
  }
  return problems
}

class NotKept extends Error {
  constructor(readonly failure: PortFailure) {
    super(failure.reason)
  }
}

const NOT_SAVED =
  "Nothing was changed, because the site's files couldn't be saved. The disk or the store they are kept in may be full, or closed to changes."

/**
 * Why a file can't be written where a folder is, or below a file; undefined where it can. `shown`:
 * the file as the site has it, from its root (story 1166).
 */
export function inTheWay(file: string, shown: string): string | undefined {
  // Asked first of the path, as `statSync` throws for one below a file.
  if (existsSync(file))
    return statSync(file).isDirectory()
      ? `${shown} is a folder, where a file of that name goes. Rename or remove the folder.`
      : undefined
  let above = shown
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    above = dirname(above)
    if (!existsSync(dir)) continue
    return statSync(dir).isDirectory()
      ? undefined
      : `${above} is a file, where the folder of ${shown} goes. Rename or remove the file.`
  }
  return undefined
}

/** The store the files are kept in, or a workspace's copy of them, would not take a change. */
export class FilesNotSaved extends Error {
  constructor(override readonly cause: unknown) {
    super(NOT_SAVED)
  }
}

/** Runs what keeps files off this disk, so that its failure is told as one of files (story 1008). */
export async function keepingFiles<T>(keep: () => Promise<T> | undefined): Promise<T | undefined> {
  try {
    return await keep()
  } catch (error) {
    throw new FilesNotSaved(error)
  }
}

/** Why files were not saved, logged and told; undefined for an error of anything else. */
export function filesNotSaved(error: unknown): PortFailure | undefined {
  const onDisk = error instanceof Error && 'syscall' in error && 'path' in error
  if (!onDisk && !(error instanceof FilesNotSaved)) return undefined
  logger('schema').error("The site's files couldn't be saved: {error}", {
    error: String(error instanceof FilesNotSaved ? error.cause : error),
  })
  return { ok: false, status: 500, reason: NOT_SAVED }
}

/** Another process changed the site's files while a save was made from them. */
class FilesChanging extends Error {}
const CHANGING =
  'Nothing was changed: the site’s files are being changed by someone or something else. Try again in a moment.'
const SAVE_TRIES = 5

const refusedWhole = (error: unknown): PortFailure => {
  if (error instanceof NotKept) return error.failure
  if (error instanceof DefinitionWriteError)
    return { ok: false, status: 400, reason: error.message }
  if (error instanceof TemplateRenameClash)
    return { ok: false, status: 409, reason: `Nothing was changed: ${error.message}.` }
  if (error instanceof FilesChanging) return { ok: false, status: 409, reason: CHANGING }
  const failure = filesNotSaved(error)
  if (failure) return failure
  throw error
}

const dirsOf = (files: SchemaFiles): FilesDirs => ({
  schemaDir: files.schemaDir,
  componentsDir: componentsDirOf(files),
  siteDir: files.siteDir,
})

const filesHandsOf = (files: SchemaFiles): WorkHands<MainFiles> =>
  filesHands({
    dirs: () => dirsOf(files),
    store: files.store,
    sendAll: async () => files.onChanged?.(),
  })

/**
 * Runs a save of a definition, its row and its file: where any of it is refused or fails, neither is
 * kept (stories 1005, 1008). A deletion and a move are the same. `work` is given a copy of the files
 * to write in; what it changed there is noted with its rows, and is in the site's own files once
 * they are committed, by the next server where this one stops (story 1097). What a workspace saves
 * is rows alone, so it is `inRows`. `also` is what else is to follow, and `hands` who does it.
 */
export async function savedWhole<T extends { ok: true }>(
  db: Db,
  files: SchemaFiles | undefined,
  work: (tx: Db, files: SchemaFiles | undefined) => Promise<T | PortFailure>,
  how: {
    inRows?: boolean
    /** Changes the copy before the transaction begins, answering what a sync will take from it. */
    first?: (on: SchemaFiles) => Promise<SchemaSet>
    /** With no member saved meanwhile. */
    holdsMembers?: boolean
    /** As its transaction has committed, before its files are written. */
    committed?: () => void
    /** After each try that kept nothing, with its transaction undone. */
    undone?: () => void
    also?: () => Partial<MainFiles>
    hands?: WorkHands<MainFiles>
  } = {},
): Promise<T | PortFailure> {
  const kept = async (tx: Db, on: SchemaFiles | undefined) => {
    const done = await work(tx, on)
    if (!done.ok) throw new NotKept(done)
    return done
  }
  if (!files?.writable || how.inRows)
    return db.transaction((tx) => kept(tx, files)).catch((error: unknown) => refusedWhole(error))
  const own = filesHandsOf(files)
  const hands = { steps: { ...own.steps, ...how.hands?.steps } }
  const attempt = async (tries: number): Promise<T | PortFailure> => {
    let copy: DefinitionCopy | undefined
    let noted: number | undefined
    let done: T | undefined
    try {
      const importing = await files.earlierImport?.(db)
      if (importing) return { ok: false, status: 409, reason: `Nothing was changed: ${importing}` }
      await finishEarlierFiles(db, own)
      if (await filesWaiting(db)) throw new FilesNotSaved('an earlier change waits for its files')
      const site = dirsOf(files)
      copy = copyDefinitions(site)
      const { dirs, changed, overtaken } = copy
      await reached('definitions:copied')
      let sends = false
      // Asked before the transaction, which nothing may wait in (story 1314).
      const away = await keepingFiles(() => files.store?.list()).then(
        () => undefined,
        (error: unknown) => error,
      )
      const on: SchemaFiles = {
        ...files,
        ...dirs,
        changing(file) {
          const shown = relative(dirname(dirs.schemaDir), file).split(sep).join('/')
          const why = inTheWay(file, shown)
          if (why) throw new DefinitionWriteError(`Nothing was changed: ${why}`)
        },
        onChanged: async () => {
          sends = true
        },
      }
      const taking = await how.first?.(on)
      // Whoever holds more than one lock takes them in one order, and none in a transaction (story 1069).
      const holding = <R>(run: () => Promise<R>) => {
        const members = () => (how.holdsMembers ? db.locks.withLock(Locks.MemberTree, run) : run())
        return taking ? holdingWhatChanges(db, taking, members) : members()
      }
      const save = async (tx: Db) => {
        const done = await kept(tx, on)
        const { made, gone, files: written } = changed()
        const also = how.also?.() ?? {}
        const changes = [...(also.files ?? []), ...written]
        if (changes.length + made.length + gone.length + (also.media?.length ?? 0) === 0)
          return done
        mayWrite(site, changes)
        // In this order: a change writes its files, and only then forgets that they waited.
        if ((await filesWaiting(tx)) || (await definitionsOut(tx)) || overtaken())
          throw new FilesChanging()
        if (sends && away) throw away
        noted = await noteWork(tx, MAIN_FILES, { ...also, files: changes, made, gone })
        await reached('definitions:written')
        return done
      }
      done = await holding(() => db.transaction(save))
      how.committed?.()
    } catch (error) {
      how.undone?.()
      if (!(error instanceof FilesChanging) || tries <= 1) return refusedWhole(error)
    } finally {
      copy?.close()
    }
    if (done === undefined) {
      await Bun.sleep(50)
      return attempt(tries - 1)
    }
    if (noted === undefined) return done
    await reached('definitions:committed')
    const id = noted
    // Nested in another's transaction, its files are for once that has committed.
    await afterCommit(db, async (on) => {
      await finishWork(on, MAIN_FILES, hands, id)
    })
    return done
  }
  return db.locks.withLock(Locks.Schema, () => attempt(writingIn(db) ? 1 : SAVE_TRIES))
}

export function createSchemaFileWriter(
  db: Db,
  files: SchemaFiles,
  kind: SchemaTypeKind = 'document',
): SchemaFileWriter {
  const plural = { document: 'Content types', media: 'Media types', member: 'Member types' }[kind]
  const managed = () => existsSync(files.schemaDir)

  /**
   * The database already matches the files; record their hash so the next sync is
   * a no-op, then hand the files to wherever they durably live.
   */
  const settle = async () => {
    const state = await currentSchemaState(db)
    await updateSchemaStateHash(db, state.id, hashSchemaSet(loadSite(files).set))
    await files.onChanged?.()
  }

  const load = () => loadSite(files)
  const write = (edits: readonly DefinitionFileEdit[]) => {
    for (const edit of edits) {
      files.changing?.(edit.file)
      if (edit.next === null) rmSync(edit.file, { force: true })
      else {
        mkdirSync(dirname(edit.file), { recursive: true })
        writeFileSync(edit.file, edit.next)
      }
    }
  }

  const roots = importRoots({ componentsDir: componentsDirOf(files), schemaDir: files.schemaDir })
  const site = dirname(files.schemaDir)
  const inSite = (file: string) => relative(site, file).split(sep).join('/')
  /** Refuses a move onto a file that is there, or in the way of what is scheduled. */
  const clear = async (moves: ReadonlyMap<string, string>) => {
    for (const [from, to] of moves)
      if (existsSync(to) && !isSameFolder(from, to))
        throw new DefinitionWriteError(
          `Nothing was changed: there is already a file ${inSite(to)}.`,
        )
    await filesInTheWay(
      db,
      movedFiles(roots, moves).map((file) => ({ ...file, path: inSite(file.path) })),
    )
  }
  /** Takes a folder, and then each definition not in the folder it is to be in, with its template (story 1008). */
  const toFolders = async (
    changes: readonly DefinitionChange[],
    folder?: FolderMove,
  ): Promise<MovedFile[]> => {
    const changed: MovedFile[] = []
    if (folder && folder.from !== folder.to) {
      const root = definitionsRoot(files, folder.of)
      const [from, to] = [join(root, folder.from), join(root, folder.to)]
      if (existsSync(from)) {
        await clear(movesUnder(from, to))
        changed.push(...moveFolderFiles(roots, from, to, files))
      }
    }
    const loaded = load()
    const moves = new Map<string, string>()
    for (const { kind: of, model } of changes) {
      const file = definitionFileOf(loaded, of, model.alias)
      const to = file && join(definitionsRoot(files, of), model.folder ?? '')
      if (!to || to === dirname(file) || isSameFolder(to, dirname(file))) continue
      moves.set(file, join(to, basename(file)))
      const template = join(dirname(file), `${model.alias}.tsx`)
      if (of === 'document' && existsSync(template))
        moves.set(template, join(to, basename(template)))
    }
    if (moves.size === 0) return changed
    await clear(moves)
    return [...changed, ...moveFiles(roots, moves, files)]
  }

  const heldRefusal = (): PortFailure | undefined => {
    const reason = managed() ? files.held?.() : undefined
    return reason === undefined ? undefined : { ok: false, status: 409, reason }
  }

  return {
    refuseDataType: () => (managed() ? (heldRefusal() ?? codeLockedRefusal(files)) : undefined),
    assertNotHeld: () => notHeld(db, files),

    refuse(aggregate) {
      if (!managed()) return undefined
      const held = heldRefusal()
      if (held) return held
      // Story 540: a member type is the site's setting in `schema/`, not code the lock keeps.
      if (files.writable) return kind === 'member' ? undefined : codeLockedRefusal(files)
      const file = definitionFileOf(load(), kind, aggregate.alias)
      const shown = file ? relative(process.cwd(), file) : 'its file'
      return {
        ok: false,
        status: 409,
        reason: `${plural} are kept with this site's files, so they can't be changed here. To change this one, edit ${shown} in the site's code and deploy it.`,
      }
    },

    async bumpVersion(classification) {
      if (!managed() || !files.writable || classification === 'none') return
      const loaded = loadSite(files)
      const next = nextSchemaVersion(loaded.set.version, classification)
      if (next === loaded.set.version) return
      const file = join(files.schemaDir, 'schema.ts')
      const text = existsSync(file) ? readFileSync(file, 'utf8') : undefined
      const { urls, environments } = loaded.set
      files.changing?.(file)
      writeFileSync(file, settingsAt(files.schemaDir, text, { version: next, urls, environments }))
      logger('schema').info('Schema version {from} → {to} ({classification})', {
        from: loaded.set.version,
        to: next,
        classification,
      })
    },

    async write(aggregate, previousAlias, place) {
      if (!managed() || !files.writable) return
      const set = await exportSchemaSet(db, loadSite(files).set.version)
      const list =
        kind === 'document'
          ? set.contentTypes
          : kind === 'media'
            ? (set.mediaTypes ?? [])
            : (set.memberTypes ?? [])
      const type = list.find((t) => t.key === aggregate.key)
      if (!type) return
      // Checked before the save, which `schemaProblems` refuses, so the file always
      // follows the database.
      const loaded = load()
      const change = placed({ kind, model: type, previousAlias }, place)
      // Story 498: a renamed type's template is renamed with it.
      if (kind === 'document' && previousAlias && files.componentsDir)
        write(templateRenameEdits(files.componentsDir, previousAlias, type.alias))
      // A definition is changed where it differs; a new one is written in its kind's folder.
      write(
        definitionEdits(loaded, loaded.dirs, change) ?? [
          newDefinitionFile(loaded, loaded.dirs, change),
        ],
      )
      await settle()
    },

    async remove(alias) {
      if (!managed() || !files.writable) return
      const file = definitionFileOf(load(), kind, alias)
      if (file) write([{ file, next: null }])
      await settle()
    },

    async writeDataType(model, place) {
      if (!managed() || !files.writable || !model.alias) return
      const set = await exportSchemaSet(db, loadSite(files).set.version)
      const dataType = set.dataTypes.find((d) => d.key === model.key)
      const loaded = load()
      const written = definitionFileOf(loaded, 'data', model.alias)
      // An unchanged built-in has no file; a changed one does.
      if (!dataType) {
        if (written) write([{ file: written, next: null }])
        await settle()
        return
      }
      const change = { kind: 'data' as const, model: inFolder(dataType, place) }
      write(
        definitionEdits(loaded, loaded.dirs, change) ?? [
          newDefinitionFile(loaded, loaded.dirs, change),
        ],
      )
      await settle()
    },

    async removeDataType(alias) {
      if (!managed() || !files.writable) return
      const file = definitionFileOf(load(), 'data', alias)
      if (file) write([{ file, next: null }])
      await settle()
    },

    async writeLanguages() {
      if (!managed() || !files.writable) return
      const loaded = loadSite(files)
      const set = await exportSchemaSet(db, loaded.set.version)
      writeSetup(
        setupPaths('languages', { schemaDir: files.schemaDir, siteDir: dirname(files.schemaDir) }),
        setupPlacesOf(loaded),
        { kind: 'languages', languages: set.languages },
      )
      await settle()
    },

    async writeUrlOptions(urls) {
      if (!managed() || !files.writable) return
      const loaded = loadSite(files)
      const { version, environments, upgradedFrom } = loaded.set
      writeSetup(
        setupPaths('site', { schemaDir: files.schemaDir, siteDir: dirname(files.schemaDir) }),
        setupPlacesOf(loaded),
        {
          kind: 'site',
          settings: {
            version,
            urls,
            ...(environments ? { environments } : {}),
            ...(upgradedFrom ? { upgradedFrom } : {}),
          },
        },
      )
      await settle()
    },

    async rewriteAll(by, folder) {
      if (!managed() || !files.writable) return
      const set = await exportSchemaSet(db, loadSite(files).set.version)
      const texts = new Map<string, Pick<MovedFile, 'before' | 'after'>>()
      const note = ({ path, before, after }: MovedFile) =>
        texts.set(path, {
          before: texts.has(path) ? (texts.get(path)?.before ?? null) : before,
          after,
        })
      for (const file of await toFolders(definitionChanges(set), folder)) note(file)
      const record = async () => {
        const changed = [...texts].map(([path, text]) => ({ path, ...text }))
        for (const file of recorded(files, changed))
          await recordEdit(db, by, file.path, file.before, file.after)
      }
      const loaded = loadSite(files)
      const problems = validateSchemaSet(set)
      if (problems.length > 0) {
        const detail = problems.map((p) => `${p.file}: ${p.message}`).join('; ')
        logger('schema').error('Not rewriting the schema files: {detail}', { detail })
        return record()
      }
      const changes = definitionChanges(set)
      for (const change of changes) {
        const now = load()
        const { kind: of, model } = change
        // One an earlier release left with no file waits for an alias it can have (story 1005).
        const problem = definitionAliasProblem(of, model.alias)
        if (problem && !definitionFileOf(now, of, model.alias)) {
          logger('schema').warn('A type has no file: {problem}', { problem })
          continue
        }
        const edits =
          definitionEdits(now, loaded.dirs, change) ??
          [newDefinitionEdit(now, loaded.dirs, change)].flatMap((e) => (e ? [e] : []))
        for (const { file, next } of edits)
          note({
            path: file,
            before: existsSync(file) ? readFileSync(file, 'utf8') : null,
            after: next,
          })
        write(edits)
      }
      await record()
      // Written into it by its new name, a folder renamed by its case alone may keep the old one.
      for (const { kind: of, model } of changes)
        if (model.folder) nameAsAsked(definitionsRoot(files, of), model.folder)
      await settle()
    },

    fileOf(of, alias) {
      if (!managed()) return undefined
      const file = definitionFileOf(load(), of, alias)
      if (!file || !existsSync(file)) return undefined
      const site = dirname(files.schemaDir)
      return { path: relative(site, file).split(sep).join('/'), text: readFileSync(file, 'utf8') }
    },
  }
}

/** Where a workspace keeps its copy of `schema/` among its files (story 376). */
export const WORKSPACE_SCHEMA_PREFIX = 'schema/'

/**
 * Story 789: the site's definition files as saving what `db` holds now would change them: each
 * type changed or gone, before it is written. `before` are the database's own texts, for a
 * site with no files.
 */
export async function definitionWrites(
  db: Db,
  files: SchemaFiles,
  before: ReadonlyMap<string, string>,
): Promise<FileWrite[]> {
  if (!existsSync(files.schemaDir)) {
    const after = await definitionTexts(db)
    return [...new Set([...before.keys(), ...after.keys()])].map((path) => ({
      path,
      before: before.get(path) ?? null,
      after: after.get(path) ?? null,
    }))
  }
  const loaded = loadSite(files)
  const set = await exportSchemaSet(db, loaded.set.version)
  const site = dirname(files.schemaDir)
  return definitionChanges(set).flatMap((change) =>
    (definitionEdits(loaded, loaded.dirs, change) ?? []).map((edit) => ({
      path: relative(site, edit.file).split(sep).join('/'),
      before: existsSync(edit.file) ? readFileSync(edit.file, 'utf8') : null,
      after: edit.next,
    })),
  )
}

/** The database's definitions as a site's files would hold them, for a site that has none. */
const definitionTexts = async (db: Db): Promise<Map<string, string>> =>
  new Map(
    siteFiles(await exportSchemaSet(db, '1.0.0'), { scaffold: false, check: false }).map((file) => [
      file.path,
      file.text,
    ]),
  )

async function notHeld(db: Db, files: SchemaFiles | undefined): Promise<void> {
  const held = files && existsSync(files.schemaDir) ? files.held?.() : undefined
  if (held) throw new FilesHeldBackError(held, await currentSchemaState(db))
}

/**
 * Story 789: saves definitions in Main in one transaction, undone where a file they are kept in
 * is one a scheduled workspace changes and nobody said to go ahead.
 */
export async function definitionsSaved<T>(
  db: Db,
  files: SchemaFiles | undefined,
  work: (tx: Db) => Promise<T>,
): Promise<T> {
  await notHeld(db, files)
  if (!files || !(await anythingScheduled(db))) return work(db)
  const before = existsSync(files.schemaDir) ? new Map<string, string>() : await definitionTexts(db)
  return db.transaction(async (tx) => {
    const value = await work(tx)
    await filesInTheWay(tx, await definitionWrites(tx, files, before))
    return value
  })
}

/** What is wrong with a workspace's definitions, as its own rows would write them. */
export async function workspaceSchemaProblems(
  db: Db,
  files: SchemaFiles,
  workspace: WorkspaceScope,
): Promise<string[]> {
  const set = await exportSchemaSet(db, '1.0.0', { workspace })
  return [
    ...definitionProblems(set, files),
    ...(await formCompositionProblems(db, set, files, workspace)),
  ]
}

/**
 * The writer for a workspace (story 376): a type or data type saved there is
 * written into the workspace's own copy of `schema/`, with the class of the
 * change. The version, languages and URL options are the site's and are left;
 * a site whose files are read-only refuses the save, as Main's does.
 */
export function createWorkspaceSchemaFileWriter(
  db: Db,
  files: SchemaFiles,
  kind: SchemaTypeKind,
  workspace: WorkspaceScope,
): SchemaFileWriter {
  // Its own copy is written, whatever this server's files are behind by.
  const { held: _, ...rest } = files
  const kept: SchemaFiles = {
    ...rest,
    get writable() {
      return files.writable || files.held?.() !== undefined
    },
  }
  const shared = createSchemaFileWriter(db, kept, kind)
  const store = new WorkspaceFileRepository(db)
  let changeClass: ChangeClass = 'none'
  const exported = () => exportSchemaSet(db, '1.0.0', { workspace })
  /**
   * Story 505: the workspace's definitions, laid out as the site has them, for `use` to
   * work out a change in TypeScript; what it returns is written into the workspace's files.
   */
  const inWorkspaceTree = async (
    use: (tree: DefinitionTree) => ReadonlyArray<{ file: string; next: string | null }> | undefined,
    changeClassOf: (next: string | null) => ChangeClass,
  ): Promise<boolean> => {
    const edits = await workspaceTree(db, files, workspace, (tree) =>
      use(tree)?.flatMap((edit) => {
        const key = tree.keyOf(edit.file)
        return key ? [{ key, next: edit.next }] : []
      }),
    )
    if (!edits) return false
    // Member types and workflows are Main's alone (stories 540, 674): nothing a workspace saves changes one.
    for (const edit of edits.filter((e) => !isMainOnlyKey(e.key)))
      await keepingFiles(() =>
        store.write(workspace.id, edit.key, edit.next, changeClassOf(edit.next)),
      )
    return true
  }
  /** The folder of a definition's file, as a workspace has no other record of it (story 997). */
  const folderNow = (
    tree: DefinitionTree,
    of: SchemaTypeKind | 'data',
    alias: string,
  ): NewTypePlace | undefined => {
    const file = fileHere(tree, of, alias)
    if (!file) return undefined
    const folder = relative(definitionsRoot(tree.dirs, of), dirname(file))
    return folder.startsWith('..') ? undefined : { folder: folder.split(sep).join('/') }
  }
  /** A type's or data type's change, as the edits to the workspace's files. */
  const typedEdits = (tree: DefinitionTree, change: DefinitionChange): DefinitionFileEdit[] => {
    const loaded = withUnread(tree)
    const edits = definitionEdits(loaded, loaded.dirs, change)
    if (edits) return edits
    const unread = fileHere(tree, change.kind, change.previousAlias ?? change.model.alias)
    const key = unread && tree.keyOf(unread)
    if (key) saidBeside([writtenAfresh(key)])
    return [newDefinitionFile(loaded, loaded.dirs, asItWas(tree, change))]
  }
  return {
    refuse: (aggregate) => shared.refuse(aggregate),
    refuseDataType: (alias) => shared.refuseDataType(alias),
    assertNotHeld: async () => {},
    async bumpVersion(classification) {
      changeClass = classification
    },
    async write(aggregate, previousAlias, place) {
      const set = await exported()
      const list =
        kind === 'document'
          ? set.contentTypes
          : kind === 'media'
            ? (set.mediaTypes ?? [])
            : (set.memberTypes ?? [])
      const type = list.find((t) => t.key === aggregate.key)
      if (!type) return
      const cls = changeClass
      const typed = await inWorkspaceTree(
        (tree) => {
          const at = place ?? folderNow(tree, kind, previousAlias ?? type.alias)
          const edits = typedEdits(tree, placed({ kind, model: type, previousAlias }, at))
          // Story 498: a renamed type's template is renamed with it, in the workspace's copy.
          return kind === 'document' && previousAlias
            ? [...templateRenameEdits(tree.dirs.componentsDir, previousAlias, type.alias), ...edits]
            : edits
        },
        () => cls,
      )
      if (typed) changeClass = 'none'
    },
    async remove(alias) {
      const took =
        definitionAliasProblem(kind, alias) === undefined &&
        (await inWorkspaceTree(
          (tree) => {
            const file = fileHere(tree, kind, alias)
            return file ? [{ file, next: null }] : undefined
          },
          () => 'breaking',
        ))
      if (took) return
      // Main's with no file (stories 1166, 1285): noted by its key, as nothing else says it.
      const unfiled = [...(await typesInMain(db)).values()].find(
        (one) => one.kind === kind && one.type.alias === alias,
      )
      if (!unfiled) return
      const place = unfiledPlace(unfiled)
      await store.rebase(workspace.id, place, unfiledText(unfiled), null)
      await store.write(workspace.id, place, null, 'breaking')
    },
    async writeDataType(model, place) {
      if (!model.alias) return
      const dataType = (await exported()).dataTypes.find((d) => d.key === model.key)
      const alias = model.alias
      await inWorkspaceTree(
        (tree) => {
          const file = fileHere(tree, 'data', alias)
          if (!dataType) return file ? [{ file, next: null }] : undefined
          const at = place ?? folderNow(tree, 'data', alias)
          return typedEdits(tree, { kind: 'data', model: inFolder(dataType, at) })
        },
        () => 'additive',
      )
    },
    async removeDataType(alias) {
      await inWorkspaceTree(
        (tree) => {
          const file = fileHere(tree, 'data', alias)
          return file ? [{ file, next: null }] : undefined
        },
        () => 'breaking',
      )
    },
    async writeLanguages() {},
    async writeUrlOptions() {},
    async rewriteAll() {},
    fileOf: () => undefined,
  }
}

/** Where the backoffice writes schema files, and whether it may. */
export function schemaFiles(config: CromboloConfig): SchemaFiles {
  const store = config.schemaStore
  return {
    schemaDir: config.schemaDir,
    componentsDir: config.componentsDir,
    siteDir: config.siteDir,
    // Read each time: a server's files may be behind what another published (story 1066).
    get writable() {
      return mayWriteDefinitions(config)
    },
    held: () => (config.schemaWritable ? filesHeldBack(config) : undefined),
    offers: () => config.bundles.map(offerOf),
    codeLocked: contentFilesLocked(config),
    store,
    earlierImport: (db) => wholeFolders(db, config),
    // Only when a store is configured: a schema directory in a repository is
    // already where the files durably live.
    onChanged: store
      ? async () => {
          const report = await publishSchema(store, config.schemaDir)
          if (report.written.length > 0 || report.removed.length > 0) {
            logger('schema').info(
              'Published schema to {store}: {written} written, {removed} removed',
              {
                store: store.description,
                written: report.written.length,
                removed: report.removed.length,
              },
            )
          }
        }
      : undefined,
  }
}
