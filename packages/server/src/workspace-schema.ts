/**
 * A workspace's files in the server (stories 376, 377). When a workspace opens,
 * it takes a copy of Main's schema files, components, stylesheets and scripts,
 * kept by hash; its type rows are built from its schema copy at its first schema
 * save. At merge each file it changed is merged three ways (its copy at open, its
 * own, Main's now): the schema files synced into Main on the merge's own
 * transaction, every file then written where it lives, and put back if the merge
 * is undone. A file the site reads only as it starts (`site/`: its package, its
 * config, routes, jobs) is carried to the merge and takes effect there. "Update
 * from Main" is the same merge the other way. docs/workspaces.md.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { ACTIONS_DIR, MIDDLEWARE_DIR, ROUTES_DIR } from '@crombolo/common'
import { type MergeUndo, valueHash } from '@crombolo/content'
import {
  atVersionOf,
  CHANGE_CLASSES,
  costlier,
  heldAsBytes,
  isMemberTypeBefore,
  isPublicFileKey,
  normaliseUuid,
  oldLayoutFolder,
  PUBLIC_FILES,
  readPublicLine,
  SITE_SETTINGS_FILE,
  sameButVersion,
  versionSaid,
} from '@crombolo/core'
import {
  AnswerOutdatedError,
  appendCacheInstruction,
  asServer,
  type BlocksAsked,
  behindError,
  behindSays,
  type ChangeItemInput,
  CONTENT_TYPE_OBJECT_TYPES,
  type ContentTypeKind,
  ContentTypeRepository,
  compareStates,
  currentSchemaState,
  type Db,
  extensionOfSettingsFile,
  fileHash,
  type ItemsUsing,
  isDatabaseFile,
  isSettingsFile,
  isTableRowsFile,
  itemsUsing,
  LanguageRepository,
  type Leaving,
  Locks,
  languageAdded,
  leavingIn,
  lostTextWords,
  movesOn,
  type NodeSchemaState,
  remadeIn,
  SETTINGS_MEDIA_ACCESS_FILE,
  SETTINGS_SYNONYMS_FILE,
  SiteFileRepository,
  sameIso,
  shownAs,
  stateHere,
  textIfKept,
  UnfinishedWorkRepository,
  type WorkspaceFileChange,
  WorkspaceFileRepository,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
  type WorkspaceScope,
} from '@crombolo/data'
import type { LoadedMiddleware } from '@crombolo/render'
import { templateTypeOf } from '@crombolo/render'
import {
  type ChangeClass,
  type ChangeItem,
  type DefinitionSaid,
  DefinitionWriteError,
  describeDefinitionChange,
  describeFileChange,
  emptySyncReport,
  exportSchemaSet,
  nextSchemaVersion,
  type SchemaContentType,
  type SchemaLanguage,
  type SchemaProblem,
  type SyncReport,
  siteFiles,
  siteFormsIn,
  syncSchema,
} from '@crombolo/schema'
import { isPlainFilePath } from '@crombolo/transfer'
import { diff3Merge } from 'node-diff3'
import {
  isActionPath,
  isMiddlewarePath,
  isRoutePath,
  removedActionsInUse,
} from './action-modules.ts'
import { fileClass } from './adapters/change-recording.ts'
import { inTheWay, keepingFiles, WORKSPACE_SCHEMA_PREFIX } from './adapters/schema-files.ts'
import {
  applyDictionaryLines,
  dictionaryRefusals,
  WORKSPACE_DICTIONARY,
} from './adapters/workspace-dictionary.ts'
import { WORKSPACE_FILE_LIMIT } from './adapters/workspace-file-port.ts'
import {
  languagesIn,
  mainLanguagesFile,
  toInput,
  WORKSPACE_LANGUAGES,
  writeLanguagesFile,
} from './adapters/workspace-languages.ts'
import { brokenBefore, brokenBeforeWords, heldBackWords } from './broken-before.ts'
import { type ComponentCheckReport, checkComponents } from './components.ts'
import { type CromboloConfig, contentFilesLocked, contentLocked } from './config.ts'
import {
  applyDatabaseFile,
  databaseFileText,
  inApplyOrder,
  keyedConflicts,
  mergeDatabaseFile,
  mergeKeyedLines,
} from './database-files.ts'
import { cameFrom, identitiesOf, movesBetween } from './definition-identity.ts'
import { mergeText, mergeTypeDefinition } from './definition-merge.ts'
import {
  componentDefinitionFiles,
  DefinitionsRefused,
  type DefinitionTree,
  definedKindOfKey,
  folderNameFindings,
  isDefinitionKey,
  isMainOnlyKey,
  isMemberTypeKey,
  isWorkflowKey,
  MainMovedOn,
  openDefinitionTree,
  PASSED_OVER,
  saidOf,
  shownProblems,
  unreadable,
  withMainOnly,
} from './definition-tree.ts'
import { type Beside, besideBroken, keyedProblems, leftOutWords } from './definitions-beside.ts'
import { importedBySite } from './extension-process.ts'
import {
  FileMergeRefused,
  type TypeInUse,
  TypeInUseRefused,
  typeWaitedFor,
} from './file-merge-refused.ts'
import { codePatternsHere, isSiteCode, mayHoldCode, saidOfCode } from './held-code.ts'
import { typesComing, wholeFolders } from './import-finish.ts'
import { definitionsOut } from './import-notes.ts'
import { finishWork, noteWork, type WorkHands } from './journal.ts'
import type { LanguageGone } from './language-refusals.ts'
import { domainsWithout, type LanguageEdit } from './languages-in-files.ts'
import { logger } from './logging.ts'
import {
  afterFilesHands,
  type FileChange,
  filesHands,
  filesWaiting,
  finishEarlierFiles,
  MAIN_FILES,
  type MainFiles,
  saidOnDisk,
} from './main-files.ts'
import { settingsAt } from './mains-version.ts'
import { type MiddlewareChange, middlewareChanges } from './middleware-changes.ts'
import { endPrepared, NotPrepared, prepareFiles } from './prepared-files.ts'
import { preparedId } from './prepared-names.ts'
import { hashAhead, publicBytesFor, publicLineAt } from './public-bytes.ts'
import { FOLDER_KEEPER, publicInTheWay, publicPathProblem } from './public-paths.ts'
import { type PublicWrite, type ReadyPublicFiles, withPublicReady } from './public-ready.ts'
import { databaseId, recoverPublishes } from './publish-journal.ts'
import { foldersInstalled, isPackageFile, publishedCode } from './published-code.ts'
import { markRestartPending } from './restart-pending.ts'
import {
  addressesLost,
  lostItem,
  lostWords,
  type RouteChange,
  routeChanges,
} from './route-changes.ts'
import { saidBeside } from './said-beside.ts'
import { syncOptionsFor } from './schema.ts'
import { filesHeldBack } from './schema-follow.ts'
import { publishSchema, type SchemaStore } from './schema-store.ts'
import { schemaFilesIn, schemaPathOf } from './schema-transfer.ts'
import { mediaPoliciesIn, mergeSynonyms, settingsLabel, synonymsLeft } from './settings-files.ts'
import { reconcileSiteFiles } from './site-files.ts'
import { readTurnedOff, siteMiddlewareNow } from './site-middleware.ts'
import { notePackages } from './site-packages.ts'
import { publicFilesIn } from './site-public.ts'
import { routesBeside, siteRoutesNow } from './site-routes.ts'
import { tableRowsLeftOut, tableRowsRefusal } from './table-rows-files.ts'
import { foldersGone, type MovedFolder, moveFolders, placeByFiles } from './type-tree.ts'
import {
  typesInMain,
  typesWithNoFile,
  type UnfiledType,
  unfiledAt,
  unfiledNotBack,
  unfiledPlace,
  unfiledText,
  unfiledTypes,
} from './unfiled-types.ts'
import {
  groupFilesWithout,
  importedLanguages,
  languagesGoing,
  languagesPublished,
  languagesPutBack,
} from './workspace-language-removal.ts'
import { type Costed, withLosses } from './workspace-losses.ts'
import { fileName } from './workspace-marks.ts'
import { mergeTurnedOff, readWorkspaceTurned, workspaceOff } from './workspace-middleware-switch.ts'
import { createPlaces, type Placed } from './workspace-places.ts'
import {
  fileAnswered,
  fileClashes,
  type UpdateAnswer,
  type UpdateCard,
} from './workspace-update.ts'

/** A file both the workspace and Main changed, where the lines overlap. */
export interface FileConflict {
  /** A definition by its path in the schema folder; any other file by its full path. */
  path: string
  definition: boolean
  base: string | null
  mine: string | null
  theirs: string | null
  /** A type made under an alias Main has for another: joined by updating from Main (story 474). */
  otherType?: true
  /** Names what both sides are, for an answer to carry (story 999). */
  against?: string
}

/** What merging a workspace's files into Main would write, and what it cannot. */
export interface FileMergePlan {
  /** By full path in the workspace's list: the merged text, or null to remove it. */
  writes: Record<string, string | null>
  conflicts: FileConflict[]
  /** What the merged components would break (story 377), each saying where. */
  problems: string[]
  /** What was broken before it, in files it doesn't write: said, and stops nothing (story 1283). */
  brokenBefore: string[]
  /** Which of that stops it, as the live site would take only part of what it brings. */
  heldBack?: string[]
  /** Story 769: the addresses the merge adds, takes away or changes. */
  routes: RouteChange[]
  /** Story 771: the middleware it adds, takes away or changes, with what stays off. */
  middleware: MiddlewareChange[]
  /** The workspace merged, whose middleware off live stays off under what it calls them. */
  workspace?: string
  /** Why Main's definitions would refuse the merged ones, each problem named. */
  refusals: string[]
  /** Types it takes away that are still in use, which refuse it as well: `typeKeptTold` says each. */
  inUse?: TypeInUse[]
  /** Those of the types it takes away that wait in the recycle bin for them: `waitingTold` names them. */
  waiting?: TypeInUse[]
  /** The greatest class of the workspace's changes to definitions, which the version moves by. */
  change: ChangeClass
  /** Each item of the change against Main now, with how many it takes something from (stories 382, 832). */
  items: Array<Costed<ChangeItem> & { file?: { path: string; name: string } }>
  /** Main's text of each written file before the merge, for the change it records (story 381). */
  befores: Record<string, string | null>
  /** Story 604: the pages the merge deletes, by key. */
  leaving?: Leaving
  /** Story 888: the languages the workspace removed, deleted from Main with all they hold. */
  languages?: LanguageGone[]
  /** `domains.ts` without the hostnames of those. */
  domains?: LanguageEdit | undefined
  /** Story 790: those published with it, before it: their files are Main's as this one is planned. */
  onTopOf?: readonly FileMergePlan[]
  /** The file the definitions' version is in, as applying this wrote it. */
  versioned?: readonly [key: string, text: string | null]
}

/** A file a workspace changed beside Main's; `from` is where Main has it and `main` its text there. */
interface FileAgainstMain {
  key: string
  base: string | null
  mine: string | null
  now: string | null
  behind: boolean
  from: string
  main: string | null
}

/** What undoing a change writes, by path, with the languages that go (story 900). */
export type UndonePlan = Pick<FileMergePlan, 'writes' | 'befores' | 'refusals' | 'domains'> & {
  languages: LanguageGone[]
}

/** An area of files a workspace holds, besides its definitions (story 377). */
export interface FileArea {
  prefix: string
  dir: string
  extensions: readonly string[]
  /** Copied as the workspace opens; `site/` and `public/` are only carried to the merge. */
  copied: boolean
}

/** What each area's files end in, any where none is said; `site/` is held to `mayHoldCode` instead. */
const AREA_EXTENSIONS = {
  'components/': ['.tsx', '.ts'],
  'stylesheets/': ['.css'],
  'scripts/': ['.js'],
  'public/': [],
  'site/': [],
} as const satisfies Record<string, readonly string[]>

/** What a workspace's files are laid over Main's in, for a command that reads them there. */
const laidOverMain = (path: string): boolean =>
  [WORKSPACE_SCHEMA_PREFIX, 'components/', 'stylesheets/', 'scripts/'].some((area) =>
    path.startsWith(area),
  )

/** Why nothing is published while an earlier change's files can't be put in place. */
const CHANGED_MEANWHILE = 'the site’s files are being changed. Try again in a moment.'
const STILL_PLACING =
  'The files of an earlier change are still being put in place on the site’s server, so nothing was changed. The site tries again every minute.'

/** The areas, as this site has them. */
export function fileAreasOf(config: CromboloConfig): FileArea[] {
  const area = (prefix: keyof typeof AREA_EXTENSIONS, dir: string): FileArea => ({
    prefix,
    dir,
    extensions: AREA_EXTENSIONS[prefix],
    copied: prefix !== 'site/' && prefix !== PUBLIC_FILES,
  })
  return [
    area('components/', config.componentsDir),
    area('stylesheets/', config.stylesheetsDir),
    area('scripts/', config.scriptsDir),
    area(PUBLIC_FILES, config.publicDir),
    area('site/', config.siteDir),
  ]
}

/** A change made before 0.94 names a folder nothing reads now (story 521). */
export const OLD_LAYOUT_PLACE =
  'is where releases before 0.94 kept definitions, which this release no longer reads'

/** Story 540: member types are the site's settings, which a change never carries. */
export const MEMBER_TYPE_PLACE =
  "is a member type, which is the site's own setting and changed only in Main, so a change does not carry it"

/** Story 674: workflows are set in Main, so a change never carries one. */
export const WORKFLOW_PLACE = 'is a workflow, and workflows are set in Main, in Settings'

/**
 * Why a change may not carry a file under this key, or undefined (story 481): written as
 * one place, in an area a workspace holds, and a file that area takes. A change read from
 * outside is held to it; a key already in a workspace is held to `isPlainFilePath` alone.
 */
export function changeFileProblem(key: string): string | undefined {
  if (!isPlainFilePath(key)) return 'is not written as one place inside the site'
  if (oldLayoutFolder(key)) return OLD_LAYOUT_PLACE
  if (isMemberTypeBefore(key) || isMemberTypeKey(key)) return MEMBER_TYPE_PLACE
  if (isWorkflowKey(key)) return WORKFLOW_PLACE
  if (isDatabaseFile(key)) return undefined
  if (key.startsWith(WORKSPACE_SCHEMA_PREFIX)) {
    const rest = key.slice(WORKSPACE_SCHEMA_PREFIX.length)
    return schemaPathOf(rest) === rest ? undefined : 'has no place among the definitions'
  }
  const prefix = (Object.keys(AREA_EXTENSIONS) as Array<keyof typeof AREA_EXTENSIONS>).find((p) =>
    key.startsWith(p),
  )
  if (!prefix) return 'is outside what a change carries'
  const rest = key.slice(prefix.length)
  if (prefix === 'site/')
    return mayHoldCode(rest) ? undefined : 'is not a file the site reads as it starts'
  if (prefix === PUBLIC_FILES) return publicPathProblem(rest)
  const takes: readonly string[] = AREA_EXTENSIONS[prefix]
  return takes.some((e) => rest.toLowerCase().endsWith(e))
    ? undefined
    : `is not a file ${prefix} takes (${takes.join(', ')})`
}

/** A module of server code, which builds no rows: an action (story 722), a route (769) or a middleware (771). */
const isModuleKey = (key: string): boolean =>
  isActionPath(key) || isRoutePath(key) || isMiddlewarePath(key)

/** What a workspace follows Main's of while it has not changed it: its definitions (story 558) and modules. */
const isFollowedKey = (key: string): boolean =>
  (isDefinitionKey(key) || isModuleKey(key)) && !isMainOnlyKey(key)

const RANK: Record<ChangeClass, number> = {
  none: 0,
  additive: 1,
  'data-requiring': 2,
  breaking: 3,
}

/**
 * Story 789: three ways where one side's word is taken: each stretch of lines both changed apart
 * is `take`'s, and every other change of either stays. Pure.
 */
export function mergeTextTaking(
  base: string | null,
  mine: string | null,
  theirs: string | null,
  take: 'mine' | 'theirs',
): string | null {
  const own = take === 'mine' ? mine : theirs
  if (base === null || mine === null || theirs === null) return own
  // What stands for bytes is one side's whole.
  if ([base, mine, theirs].some((text) => readPublicLine(text)))
    return mine === base ? theirs : theirs === base ? mine : own
  return diff3Merge(mine.split('\n'), base.split('\n'), theirs.split('\n'), {
    excludeFalseConflicts: true,
  })
    .flatMap((part) => part.ok ?? (take === 'mine' ? part.conflict?.a : part.conflict?.b) ?? [])
    .join('\n')
}

/** What putting a file in a workspace, or taking it out, did there. */
export type Laid = 'added' | 'replaced' | 'removed' | 'not-there' | 'as-it-is'

/** Three ways for one file, any side possibly absent (null). */
function mergeFile(
  base: string | null,
  mine: string | null,
  theirs: string | null,
): { text: string | null } | undefined {
  if (mine === theirs) return { text: mine }
  if (theirs === base) return { text: mine }
  if (mine === base) return { text: theirs }
  if (base === null || mine === null || theirs === null) return undefined
  if ([base, mine, theirs].some((text) => readPublicLine(text))) return undefined
  const text = mergeText(base, mine, theirs)
  return text === undefined ? undefined : { text }
}

/** Every file of an area on disk, by its `/`-separated path in it; dot folders and packages left out. */
export function filesOfArea(area: FileArea): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (at: string) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (
        area.extensions.some((e) => entry.name.toLowerCase().endsWith(e)) &&
        statSync(path).size <= WORKSPACE_FILE_LIMIT
      )
        out.set(relative(area.dir, path).split(sep).join('/'), readFileSync(path, 'utf8'))
    }
  }
  walk(area.dir)
  return out
}

export function createWorkspaceSchema(
  db: Db,
  config: CromboloConfig,
  boot: {
    nodeId: string
    nodeState: NodeSchemaState
    /** Takes this server's views as they are on disk now, and answers their hash (story 609). */
    takeViews?: () => Promise<string | undefined>
    /** Told once settings were published, for what this server keeps of them. */
    settingsPublished?: () => void
    /** Lists this server's public files again (story 1221). */
    publicChanged?: () => void
  },
) {
  const publicBytes = publicBytesFor(db, config)
  const areas = fileAreasOf(config)
  const componentsArea = areas.find((a) => a.prefix === 'components/') as FileArea
  const areaOf = (key: string) => areas.find((a) => key.startsWith(a.prefix))
  /** A path as people read it: a definition by its place in the schema folder. */
  const shown = (key: string) =>
    key.startsWith(WORKSPACE_SCHEMA_PREFIX) ? key.slice(WORKSPACE_SCHEMA_PREFIX.length) : key
  /** A path as a person names it, back to its key in the workspace's list. */
  const keyFor = (path: string) =>
    areaOf(path) || path.startsWith(WORKSPACE_SCHEMA_PREFIX) || isDatabaseFile(path)
      ? path
      : `${WORKSPACE_SCHEMA_PREFIX}${path}`

  /** Main's schema files now: the folder's, or, where there is none, the database's. */
  /** Story 790: what the workspaces published before this one, in the same publish, write. */
  const laid = new AsyncLocalStorage<ReadonlyMap<string, string | null>>()
  const upon = <T>(plans: readonly FileMergePlan[], work: () => Promise<T>): Promise<T> => {
    const over = new Map<string, string | null>()
    for (const plan of plans) {
      for (const [key, text] of Object.entries(plan.writes)) over.set(key, text)
      if (plan.versioned) over.set(...plan.versioned)
    }
    return over.size > 0 ? laid.run(over, work) : work()
  }
  /** Main taken as it is with these files laid over it. */
  const over = <T>(files: ReadonlyMap<string, string | null>, work: () => Promise<T>): Promise<T> =>
    laid.run(new Map([...(laid.getStore() ?? []), ...files]), work)
  const layOver = (files: Map<string, string>, keyOf: (key: string) => string | undefined) => {
    for (const [key, text] of laid.getStore() ?? []) {
      const own = keyOf(key)
      if (own === undefined) continue
      if (text === null) files.delete(own)
      else files.set(own, text)
    }
    return files
  }

  async function sharedFiles(handle: Db = db): Promise<Map<string, string>> {
    const inSchema = (key: string) =>
      key.startsWith(WORKSPACE_SCHEMA_PREFIX)
        ? key.slice(WORKSPACE_SCHEMA_PREFIX.length)
        : undefined
    if (existsSync(config.schemaDir)) return layOver(schemaFilesIn(config.schemaDir), inSchema)
    const out = new Map<string, string>()
    for (const [key, text] of await databaseDefinitions(handle))
      if (key.startsWith(WORKSPACE_SCHEMA_PREFIX))
        out.set(key.slice(WORKSPACE_SCHEMA_PREFIX.length), text)
    return layOver(out, inSchema)
  }

  /** The database's definitions as the site's files, by key, for a site with no schema folder. */
  async function databaseDefinitions(handle: Db): Promise<Map<string, string>> {
    const all = await exportSchemaSet(handle, stateHere(boot.nodeState).version)
    const unfiled = await unfiledTypes(handle)
    const filed = (types: readonly SchemaContentType[] = []) =>
      types.filter(({ key }) => !key || !unfiled.has(normaliseUuid(key)))
    const set = {
      ...all,
      contentTypes: filed(all.contentTypes),
      mediaTypes: filed(all.mediaTypes),
      memberTypes: filed(all.memberTypes),
    }
    return new Map(
      siteFiles(set, { scaffold: false, check: false }).map((file) => [file.path, file.text]),
    )
  }

  const layout = {
    siteDir: config.siteDir,
    schemaDir: config.schemaDir,
    componentsDir: config.componentsDir,
  }
  /** Definitions by key, laid out and loaded; the caller closes it. */
  const treeOf = (files: ReadonlyMap<string, string>) => openDefinitionTree(files, layout)
  /** Runs `use` on a tree of `files`, removing it after. */
  const inTree = async <T>(
    files: ReadonlyMap<string, string>,
    use: (tree: DefinitionTree) => Promise<T> | T,
  ): Promise<T> => {
    const tree = treeOf(files)
    try {
      return await use(tree)
    } finally {
      tree.close()
    }
  }

  /** Main's definitions now, by key: its schema files, and its types' files in `components/`. */
  async function sharedDefinitions(handle: Db = db): Promise<Map<string, string>> {
    const definition = (key: string) => (isDefinitionKey(key) ? key : undefined)
    if (!existsSync(config.schemaDir)) return layOver(await databaseDefinitions(handle), definition)
    const out = new Map<string, string>()
    for (const [path, text] of await sharedFiles(handle))
      out.set(`${WORKSPACE_SCHEMA_PREFIX}${path}`, text)
    for (const [key, text] of componentDefinitionFiles(config.componentsDir)) out.set(key, text)
    return layOver(out, definition)
  }

  /**
   * Story 558: Main's definitions now, by key, from the database: the site's list where
   * it is kept, its rows where it has no schema folder. Only a site whose list is not yet
   * kept reads this node's disk. A text the list holds is named by its hash.
   */
  async function sharedDefinitionsNow(
    handle: Db,
  ): Promise<Map<string, { hash: string } | { text: string }>> {
    const out = new Map<string, { hash: string } | { text: string }>()
    const list = new SiteFileRepository(handle)
    if (existsSync(config.schemaDir) && (await list.currentTree()) !== undefined) {
      for (const [key, hash] of await list.list()) if (isFollowedKey(key)) out.set(key, { hash })
      return out
    }
    for (const [key, text] of await sharedDefinitions(handle))
      if (isFollowedKey(key)) out.set(key, { text })
    // Stories 722, 769, 771: Main's modules, as its folders have them.
    for (const folder of [ACTIONS_DIR, ROUTES_DIR, MIDDLEWARE_DIR]) {
      const modules: FileArea = {
        prefix: `components/${folder}/`,
        dir: join(config.componentsDir, folder),
        extensions: AREA_EXTENSIONS['components/'],
        copied: true,
      }
      for (const [path, text] of filesOfArea(modules))
        if (isModuleKey(`${modules.prefix}${path}`)) out.set(`${modules.prefix}${path}`, { text })
    }
    return out
  }

  /** Each side's files with every type known by its key, wherever it is (story 996). */
  const places = createPlaces({
    open: (files) => treeOf(withMainOnly(files, config.schemaDir, config.componentsDir)),
    definitions: (handle) => sharedDefinitions(handle),
    async paths(handle) {
      const members = [...(await sharedDefinitions(handle))].filter(([key]) => isMemberTypeKey(key))
      return new Set(
        layOver(new Map([...(await sharedCopied(handle)), ...members]), (key) => key).keys(),
      )
    },
  })

  /** The definitions and modules a workspace has not changed that Main has since, each with Main's now. */
  async function behindShared(
    handle: Db,
    workspaceId: number,
  ): Promise<Array<[string, { hash: string } | { text: string } | null]>> {
    const own = await new WorkspaceFileRepository(handle).hashes(workspaceId)
    const shared = await sharedDefinitionsNow(handle)
    const out: Array<[string, { hash: string } | { text: string } | null]> = []
    for (const key of new Set([...shared.keys(), ...own.keys()])) {
      if (!isFollowedKey(key)) continue
      const mine = own.get(key)
      if (mine && mine.base !== mine.now) continue
      const now = shared.get(key) ?? null
      const hash = now === null ? null : 'hash' in now ? now.hash : fileHash(now.text)
      if ((mine?.now ?? null) !== hash) out.push([key, now])
    }
    return out
  }

  /** Main's definitions as a tree, opened once when first asked for; `close` when done. */
  const lazyTree = (files: () => Promise<Map<string, string>>) => {
    let tree: DefinitionTree | undefined
    return {
      async get() {
        tree ??= treeOf(await files())
        return tree
      },
      close: () => tree?.close(),
    }
  }

  /**
   * Three ways for one file. The dictionary merges by item (story 392). A type written in
   * TypeScript that both changed merges as a type against Main's definitions (story 505); any other file by
   * line, and a definition the lines leave unreadable is a conflict; `update` joins two
   * types made under one alias, as a merge does not.
   */
  const mergeOf = (
    key: string,
    base: string | null,
    mine: string | null,
    now: string | null,
    direction: 'merge' | 'update' = 'merge',
    shared?: DefinitionTree,
  ): { text: string | null } | undefined => {
    ;[base, mine] = [atVersionOf(key, base, now), atVersionOf(key, mine, now)]
    const kept = mergeDatabaseFile(key, base, mine, now)
    if (kept !== undefined) return kept ?? undefined
    const typedKind = definedKindOfKey(key)
    if (
      shared &&
      typedKind &&
      typedKind !== 'data' &&
      mine !== null &&
      now !== null &&
      mine !== now &&
      // Changed on one side alone, it is that side's file to the letter (story 998).
      base !== mine &&
      base !== now
    ) {
      const typed = mergeTypeDefinition(shared, key, base, mine, now, {
        otherType: direction === 'update',
      })
      if (typed) return 'text' in typed ? { text: typed.text } : undefined
    }
    const lines = mergeFile(base, mine, now)
    if (lines && lines.text !== null && isDefinitionKey(key) && unreadable(key, lines.text))
      return undefined
    return lines
  }

  /** Story 789: one side's word taken where two changed the same: a setting's, or a line's. */
  const takingFile = (
    key: string,
    base: string | null,
    mine: string | null,
    theirs: string | null,
    take: 'mine' | 'theirs',
  ): string | null => {
    ;[base, mine] = [atVersionOf(key, base, theirs), atVersionOf(key, mine, theirs)]
    if (isDatabaseFile(key) && key !== WORKSPACE_DICTIONARY) {
      const [own, other] = take === 'mine' ? [mine, theirs] : [theirs, mine]
      const merged = (key === SETTINGS_SYNONYMS_FILE ? mergeSynonyms : mergeKeyedLines)(
        base,
        own,
        other,
        { prefer: 'mine' },
      )
      return merged ? merged.text : own
    }
    const text = mergeTextTaking(base, mine, theirs, take)
    // Lines taken from both that no longer read as a definition: the whole of one side's.
    return text !== null && isDefinitionKey(key) && unreadable(key, text)
      ? take === 'mine'
        ? mine
        : theirs
      : text
  }

  /** An edit of `main` to `next` made to `mine`, the edit standing where both changed the same. */
  const editedOver = (
    key: string,
    main: string | null,
    mine: string | null,
    next: string | null,
    tree?: DefinitionTree,
  ): string | null | undefined => {
    if (main === null || mine === null || next === null) return next
    if (tree && definedKindOfKey(key) !== 'data') {
      const typed = mergeTypeDefinition(tree, key, main, mine, next, {
        otherType: true,
        prefer: 'theirs',
      })
      if (typed && 'text' in typed) return typed.text
    }
    const text = mergeTextTaking(main, mine, next, 'theirs')
    return text !== null && isDefinitionKey(key) && unreadable(key, text) ? undefined : text
  }

  /** Two types made under one alias, which only updating from Main joins. */
  const otherTypeOf = (
    key: string,
    base: string | null,
    mine: string | null,
    now: string | null,
    shared?: DefinitionTree,
  ) => {
    if (mine === null || now === null) return false
    if (shared && definedKindOfKey(key)) {
      const typed = mergeTypeDefinition(shared, key, base, mine, now, { otherType: false })
      return typed !== undefined && 'conflict' in typed && typed.conflict === 'other-type'
    }
    return false
  }

  /** Every file a workspace copies, as Main has it now, by its key: no member type or workflow. */
  async function sharedCopied(handle: Db = db): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    for (const [path, text] of await sharedFiles(handle)) {
      const key = `${WORKSPACE_SCHEMA_PREFIX}${path}`
      if (!isMemberTypeKey(key)) out.set(key, text)
    }
    const copied = areas.filter((a) => a.copied)
    for (const area of copied)
      for (const [path, text] of filesOfArea(area))
        if (!isWorkflowKey(`${area.prefix}${path}`)) out.set(`${area.prefix}${path}`, text)
    return layOver(out, (key) =>
      copied.some(({ prefix }) => key.startsWith(prefix)) && !isWorkflowKey(key) ? key : undefined,
    )
  }

  /** One file as Main has it now, by its key; null where there is none. */
  const sharedText = (key: string, schema: ReadonlyMap<string, string>): string | null => {
    if (key.startsWith(WORKSPACE_SCHEMA_PREFIX))
      return schema.get(key.slice(WORKSPACE_SCHEMA_PREFIX.length)) ?? null
    const area = areaOf(key)
    if (!area || !isPlainFilePath(key)) return null
    const before = laid.getStore()?.get(key)
    if (before !== undefined) return before
    const file = join(area.dir, ...key.slice(area.prefix.length).split('/'))
    if (isPublicFileKey(key)) return publicLineAt(file)
    if (!existsSync(file) || statSync(file).isDirectory()) return null
    return area.prefix === 'site/' ? saidOfCode(file) : readFileSync(file, 'utf8')
  }

  /** Public files are read ahead, a piece at a time: `sharedText` reads at once, whatever their size. */
  const readAhead = (keys: Iterable<string>) =>
    hashAhead([...keys].filter(isPublicFileKey).flatMap((key) => targetOf(key) ?? []))

  /** Where a file is written, by its key; undefined for one kept elsewhere than on disk. */
  const targetOf = (key: string): string | undefined => {
    if (key.startsWith(WORKSPACE_SCHEMA_PREFIX))
      return existsSync(config.schemaDir)
        ? join(config.schemaDir, ...shown(key).split('/'))
        : undefined
    const area = areaOf(key)
    return area && join(area.dir, ...key.slice(area.prefix.length).split('/'))
  }

  /**
   * Main's components with these files laid over them, checked in a folder of their own, which is
   * gone once `use` is done with it.
   */
  async function checkedWith<T>(
    files: ReadonlyArray<readonly [string, string | null]>,
    use: (report: ComponentCheckReport, components: string) => T | Promise<T>,
  ): Promise<T> {
    const area = componentsArea
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const dir = mkdtempSync(join(process.cwd(), 'output', 'workspace-merge-views-'))
    try {
      const components = join(dir, 'components')
      if (existsSync(area.dir)) cpSync(area.dir, components, { recursive: true })
      else mkdirSync(components, { recursive: true })
      // A sign-up form and its action import a member type, which is beside the components.
      const beside = relative(dirname(resolve(area.dir)), resolve(config.schemaDir))
      if (!beside.startsWith('..') && !isAbsolute(beside) && existsSync(config.schemaDir))
        cpSync(config.schemaDir, join(dir, beside), { recursive: true })
      const places: Array<[prefix: string, dir: string]> = [
        [area.prefix, components],
        ...(beside.startsWith('..') || isAbsolute(beside)
          ? []
          : [[WORKSPACE_SCHEMA_PREFIX, join(dir, beside)] as [string, string]]),
      ]
      for (const [key, text] of files) {
        const [prefix, place] = places.find(([start]) => key.startsWith(start)) ?? []
        if (prefix === undefined || place === undefined) continue
        const target = join(place, ...key.slice(prefix.length).split('/'))
        // What is in its way too, a folder there or a file above: the site has it, and is not written to.
        for (let above = dirname(target); above !== place; above = dirname(above))
          if (existsSync(above) && !statSync(above).isDirectory()) rmSync(above)
        rmSync(target, { recursive: true, force: true })
        if (text !== null) {
          mkdirSync(dirname(target), { recursive: true })
          writeFileSync(target, text)
        }
      }
      const report = await checkComponents({
        componentsDir: components,
        siteDir: dir,
        routesBeside: routesBeside(config),
        backOfficePath: config.backOfficePath,
        types: false,
      })
      // A message names a file by where this copy of it is.
      const problems = report.problems.map((p) => ({
        ...p,
        message: p.message.replaceAll(`${dir}/`, ''),
      }))
      return await use({ ...report, problems }, components)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /**
   * What Main's components would be with the merge's laid over them: compiled
   * and imported, as a render does, so a component that no longer works with
   * Main's is found before anything is written (story 377). Story 769: and what of the site's
   * routes would change; and its middleware as merged (story 771), where a component is written.
   */
  async function componentProblems(writes: Record<string, string | null>): Promise<{
    problems: string[]
    /** What was broken before it, in files it doesn't write (story 1283). */
    brokenBefore: string[]
    /** Which of that the live site would hold what it brings back for. */
    heldBack?: string[]
    routes: RouteChange[]
    lost: string[]
    middleware?: readonly LoadedMiddleware[]
    /** Main's, as its files have it, where one of those is broken. */
    middlewareBefore?: readonly LoadedMiddleware[]
  }> {
    const area = componentsArea
    const own = Object.entries(writes).filter(([key]) => key.startsWith(area.prefix))
    if (own.length === 0) return { problems: [], brokenBefore: [], routes: [], lost: [] }
    const under = [...(laid.getStore() ?? [])]
    return checkedWith([...under, ...own], async (report, components) => {
      // Story 723: a component still importing an action the merge removes, said as that.
      const removed = own.filter(([key, text]) => text === null && isActionPath(key))
      const orphans =
        removed.length === 0
          ? []
          : removedActionsInUse(
              filesOfArea({ ...area, dir: components }),
              removed.map(([key]) => key),
            ).map((o) => ({
              file: `components/${o.file}`,
              message: `imports ${o.module}, which publishing it removes.`,
            }))
      const named = new Set(orphans.map((o) => o.file))
      // One Main has already that no module is loaded from: nothing this publish does.
      const beyond = (file: string) => file.includes('?') && !(file in writes)
      const found = report.problems.filter((p) => !named.has(p.file) && !beyond(p.file))
      const main = found.length > 0 ? await checkedWith(under, (asItIs) => asItIs) : undefined
      const { stops, before } = brokenBefore(
        found,
        main?.problems ?? [],
        new Set(own.map(([key]) => key)),
      )
      const heldBack = heldBackWords(
        before,
        own.flatMap(([key]) => (isDefinitionKey(key) ? [] : [key])),
        config.componentMiddleware,
      )
      const brokenWords = heldBack.length > 0 ? [] : brokenBeforeWords(before)
      const problems = [...orphans, ...stops].map((p) => `${p.file}: ${p.message}`)
      if (problems.length + heldBack.length > 0)
        return { problems, brokenBefore: brokenWords, heldBack, routes: [], lost: [] }
      // What a broken file answered isn't taken away by this publish.
      const routesBefore = main?.routes ?? (await siteRoutesNow(config))
      const others = routesBeside(config)
      // What of the site may call an address: its components as merged, and its scripts.
      const scripts = areas.find((a) => a.prefix === 'scripts/')
      const files = new Map<string, string>([
        ...[...filesOfArea({ ...area, dir: components })].map(
          ([path, text]) => [`components/${path}`, text] as const,
        ),
        ...[...(scripts ? filesOfArea(scripts) : [])].map(
          ([path, text]) => [`scripts/${path}`, text] as const,
        ),
      ])
      for (const [key, text] of [...under, ...Object.entries(writes)])
        if (key.startsWith('scripts/')) {
          if (text === null) files.delete(key)
          else files.set(key, text)
        }
      return {
        problems,
        brokenBefore: brokenWords,
        routes: routeChanges(routesBefore, report.routes, others, files),
        middleware: report.middleware,
        ...(main ? { middlewareBefore: main.middleware } : {}),
        lost: addressesLost(routesBefore, report.routes, others),
      }
    })
  }

  /** Story 771: what a merge does to the site's middleware, and which of it is off live and stays so. */
  async function mergedMiddleware(
    handle: Db,
    workspaceId: number,
    writes: Record<string, string | null>,
    merged: readonly LoadedMiddleware[] | undefined,
    asFiled?: readonly LoadedMiddleware[],
  ): Promise<Pick<FileMergePlan, 'middleware' | 'workspace'>> {
    const workspace = await handle.q
      .selectFrom('workspace')
      .select('key')
      .where('id', '=', workspaceId)
      .executeTakeFirst()
    if (!workspace) return { middleware: [] }
    const off = await readTurnedOff(handle)
    const own = await readWorkspaceTurned(handle, workspace.key)
    const written = new Set(Object.keys(writes).filter(isMiddlewarePath))
    if (written.size === 0 && own.on.length === 0)
      return { middleware: [], workspace: workspace.key }
    const before = asFiled ?? (await siteMiddlewareNow(config))
    const after = merged ?? (Object.keys(writes).some(isMiddlewarePath) ? undefined : before)
    if (!after) return { middleware: [], workspace: workspace.key }
    const now = workspaceOff(off, own, after)
    return {
      workspace: workspace.key,
      middleware: middlewareChanges({
        before,
        after,
        off: now.live,
        tried: new Set([...now.live].filter((one) => !now.off.has(one))),
        written,
        chain: config.middleware,
        on: config.componentMiddleware,
      }),
    }
  }

  /** Main's types of an alias, with their kinds. */
  async function typesNamed(
    handle: Db,
    alias: string,
  ): Promise<Array<{ key: string; kind: ContentTypeKind }>> {
    const types = await handle.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['n.unique_id', 'n.node_object_type'])
      .where('ct.alias', '=', alias)
      .where('ct.workspace_id', 'is', null)
      .execute()
    return types.map((row) => ({
      key: String(row.unique_id),
      kind:
        (['media', 'member'] as const).find(
          (kind) =>
            CONTENT_TYPE_OBJECT_TYPES[kind].item === String(row.node_object_type).toLowerCase(),
        ) ?? 'document',
    }))
  }

  /** What uses the types of an alias, and what waits in the recycle bin for them. */
  async function usesOfTypes(
    handle: Db,
    alias: string,
    types: ReadonlyArray<{ key: string; kind: ContentTypeKind }>,
    options: { leaving?: Leaving; blocks?: BlocksAsked } = {},
  ): Promise<{ keep: TypeInUse[]; wait: TypeInUse[] }> {
    const uses: ItemsUsing[] = []
    for (const type of types) uses.push(await itemsUsing(handle, type, options))
    const [made, blocks, waiting, binned] = (
      ['made', 'blocks', 'waiting', 'binnedBlocks'] as const
    ).map((how) => uses.flatMap((one) => one[how]))
    const said = (items: TypeInUse['items'] = [], more: { blocks?: true } = {}): TypeInUse[] =>
      items.length > 0 ? [{ type: alias, items, ...more }] : []
    return {
      keep: [...said(made), ...said(blocks, { blocks: true })],
      wait: [...said(waiting), ...said(binned, { blocks: true })],
    }
  }

  /** Story 604: the pages the workspace's merge deletes, which do not keep a type it removes. */
  async function leavingWith(
    handle: Db,
    workspaceId: number,
    deleting: readonly string[] = [],
  ): Promise<Leaving> {
    const pending = await new WorkspaceRepository(handle).pending(workspaceId)
    return leavingIn(handle, workspaceId, pending, deleting)
  }

  /**
   * Story 1285: a tree beside what was broken in the definitions `before` what was `written`, with
   * the types Main has that neither defines, which are to stay as they are.
   */
  async function beside(
    handle: Db,
    tree: DefinitionTree,
    before: () => Promise<ReadonlyMap<string, string>> | ReadonlyMap<string, string>,
    written: ReadonlySet<string>,
  ): Promise<Beside & { noFile: Set<string> }> {
    const types = await typesInMain(handle)
    const absent = typesWithNoFile(types, [tree.loaded.set])
    if (absent.size === 0 && keyedProblems(tree).length === 0)
      return { loaded: tree.loaded, stops: [], left: [], noFile: absent }
    return inTree(await before(), async (was) => {
      const stored = await exportSchemaSet(handle, tree.loaded.set.version)
      const found = besideBroken(tree, keyedProblems(was), written, stored)
      return { ...found, noFile: typesWithNoFile(types, [found.loaded.set, was.loaded.set]) }
    })
  }

  /**
   * Writes the workspace's rows from its files, as a sync of its own. `deleting`: pages about
   * to be deleted in it, besides those it deletes already.
   */
  async function build(
    workspace: WorkspaceScope,
    handle: Db = db,
    deleting: readonly string[] = [],
  ): Promise<void> {
    const leaving = await leavingWith(handle, workspace.id, deleting)
    const store = new WorkspaceFileRepository(handle)
    const definitions = withMainOnly(
      await store.files(workspace.id, isDefinitionKey),
      config.schemaDir,
      config.componentsDir,
    )
    const own = (await store.changes(workspace.id)).filter(({ path }) => isDefinitionKey(path))
    /** These without what the workspace changed. */
    const unchanged = (files: ReadonlyMap<string, string>) => {
      const out = new Map(files)
      for (const { path, base } of own) {
        if (isMainOnlyKey(path)) continue
        if (base === null) out.delete(path)
        else out.set(path, base)
      }
      return out
    }
    const written = new Set(own.map(({ path }) => path))
    const files = await inTree(definitions, (tree) =>
      withMended(handle, tree, definitions, written),
    )
    let inUse: SyncReport['inUse']
    const unfiled = await unfiledIn(workspace, handle)
    const refused = await inTree(files, async (tree) => {
      const shown = (text: string) => shownProblems(tree, [text])[0] ?? text
      const said = (problems: Pick<SchemaProblem, 'file' | 'path' | 'message'>[]) =>
        problems.map((p) => ({ file: shown(p.file), path: p.path, message: shown(p.message) }))
      const found = await beside(handle, tree, () => unchanged(files), written)
      if (found.stops.length > 0) return said(found.stops)
      saidBeside(leftOutWords(said(found.left)))
      const all = await typesInMain(handle)
      for (const key of found.noFile) {
        const one = all.get(key)
        if (one && one.kind !== 'member' && !written.has(unfiledPlace(one))) unfiled.set(key, one)
      }
      const { contentTypes, mediaTypes = [] } = found.loaded.set
      const filed = new Set(
        [...contentTypes, ...mediaTypes].flatMap(({ key }) => (key ? [normaliseUuid(key)] : [])),
      )
      for (const { key, kind } of unfiled.values())
        if (!filed.has(key))
          await new ContentTypeRepository(handle, { kind, workspace }).asInMain(key)
      const report = await syncSchema(
        handle,
        found.loaded,
        {
          nodeId: boot.nodeId,
          version: stateHere(boot.nodeState).version,
          revision: stateHere(boot.nodeState).revision,
        },
        {
          ...syncOptionsFor(config),
          workspace,
          leaving,
          unfiled: new Set(unfiled.keys()),
        },
      )
      if (report.action !== 'refused') return undefined
      inUse = report.inUse
      return report.problems.length > 0
        ? said(report.problems)
        : [{ file: '', path: '', message: report.reason ?? 'the definitions cannot be used' }]
    })
    if (refused) {
      const coming = inUse && (await typesComing(handle, config))
      throw coming
        ? new DefinitionsRefused([{ file: '', path: '', message: coming }])
        : new DefinitionsRefused(refused, inUse)
    }
    await new WorkspaceRepository(handle).setSchemaBuilt(workspace.id, true)
  }

  /** Definitions with each file that is broken in them, and not `written`, as Main has it now. */
  async function withMended(
    handle: Db,
    tree: DefinitionTree,
    files: Map<string, string>,
    written: ReadonlySet<string>,
  ): Promise<Map<string, string>> {
    const broken = new Set(keyedProblems(tree).map(({ file }) => file))
    const stale = [...broken].filter((key) => files.has(key) && !written.has(key))
    if (stale.length === 0) return files
    const now = await sharedDefinitions(handle)
    return new Map(
      [...files].map(([key, text]) => [key, stale.includes(key) ? (now.get(key) ?? text) : text]),
    )
  }

  /** Main's types with no file, but for those the workspace deletes (story 1166). */
  async function unfiledIn(workspace: WorkspaceScope, handle: Db) {
    const unfiled = await unfiledTypes(handle)
    // Members' types are Main's alone.
    for (const [key, { kind }] of unfiled) if (kind === 'member') unfiled.delete(key)
    if (unfiled.size > 0)
      for (const [path, { now }] of await new WorkspaceFileRepository(handle).hashes(workspace.id))
        if (now === null) unfiled.delete(unfiledAt(path) ?? '')
    return unfiled
  }

  /** Brings what a workspace has not changed to Main's as it is now; answers the files moved. */
  const takeMain = async (
    tx: Db,
    workspaceId: number,
    which: (key: string) => boolean = () => true,
    options: { modulesOnly?: boolean } = {},
  ): Promise<string[]> => {
    if (!options.modulesOnly) await places.settle(tx, workspaceId)
    const files = (await behindShared(tx, workspaceId)).filter(([key]) => which(key))
    const store = new WorkspaceFileRepository(tx)
    for (const [key, now] of files) await store.follow(workspaceId, key, now)
    if (options.modulesOnly || files.every(([, now]) => now === null)) return files.map(([k]) => k)
    // What came names a type the workspace moved by where Main has it.
    const { own, toOwn, close } = await places.placed(tx, workspaceId)
    try {
      if (own.size > 0)
        for (const [key] of files) {
          const text = (await store.held(workspaceId, key))?.text ?? null
          const next = text === null ? null : toOwn(key, text)
          if (next !== text) await store.rebase(workspaceId, key, text, next)
        }
    } finally {
      close()
    }
    return files.map(([key]) => key)
  }

  /**
   * Story 901: what `write` changes in a workspace and its rows built from it, both or neither.
   * Under the schema's lock, which a publish holds, so Main's definitions are taken as the pages
   * they are checked against have them. Where Main's do not build with the workspace's own, it
   * keeps its types as they were. `write` may run twice, and answers whether to build.
   */
  async function rebuilt(
    workspace: WorkspaceScope,
    write: (tx: Db) => Promise<boolean> = async () => true,
    deleting: readonly string[] = [],
  ): Promise<void> {
    let moved = 0
    const attempt = (following: boolean) =>
      db.transaction(async (tx) => {
        if (!(await write(tx))) return
        if (following) moved = (await takeMain(tx, workspace.id)).length
        await build(workspace, tx, deleting)
      })
    await db.locks.withLock(Locks.Schema, async () => {
      try {
        await attempt(true)
      } catch (error) {
        if (!(error instanceof DefinitionsRefused) || moved === 0) throw error
        await attempt(false).catch((alone: unknown) => {
          // In use only because Main's types were left out: nothing the person did.
          if (
            alone instanceof DefinitionsRefused &&
            alone.inUse &&
            alone.inUse.alias !== error.inUse?.alias
          )
            throw new MainMovedOn()
          throw alone
        })
      }
    })
  }

  /**
   * Main's definitions with the merge's laid over them, by key, at the version it moves
   * them to, which is raised from Main's own; `settings` is the key of the file that says it.
   */
  async function mergedDefinitions(
    handle: Db,
    definitions: ReadonlyArray<[string, string | null]>,
    change: ChangeClass,
  ): Promise<{ files: Map<string, string>; next: string; settings: string }> {
    const files = await sharedDefinitions(handle)
    const main = files.get(SITE_SETTINGS_FILE) ?? null
    for (const [key, text] of definitions) {
      if (text === null) files.delete(key)
      else files.set(key, atVersionOf(key, text, main))
    }
    // The version, addresses and environments are all in the settings' own file.
    const said = files.get(SITE_SETTINGS_FILE)
    const set = await inTree(
      new Map(said === undefined ? [] : [[SITE_SETTINGS_FILE, said]]),
      (tree) => tree.loaded.set,
    )
    const next = nextSchemaVersion(
      versionSaid(main) ?? set.version,
      change === 'none' ? 'additive' : change,
    )
    const settings = { version: next, urls: set.urls, environments: set.environments }
    files.set(
      SITE_SETTINGS_FILE,
      settingsAt(config.schemaDir, files.get(SITE_SETTINGS_FILE), settings),
    )
    return { files, next, settings: SITE_SETTINGS_FILE }
  }

  /**
   * Each written file's change against Main before it: a definition by what it says,
   * whichever form it is in (story 505), and any other file as a file. Languages Main has
   * no file of are compared with those it has (story 861).
   */
  async function describeWrites(
    handle: Db,
    writes: Record<string, string | null>,
    beforeOf: (key: string) => string | null,
    /** Main's definitions already read, where the caller has them. */
    main?: { get(): Promise<DefinitionTree> },
  ): Promise<{ said: Map<string, ChangeItem[]>; moved: ReadonlyMap<string, string> }> {
    const out = new Map<string, ChangeItem[]>()
    const typed = Object.keys(writes).filter((key) => isDefinitionKey(key) && key.endsWith('.ts'))
    const asFiles = (key: string, text: string | null, from = key) =>
      describeFileChange(key, beforeOf(from), text, shown(key))
    // A file moved (story 505): taken from one folder and put in another of its area, by name.
    const moved = new Map<string, string>()
    const area = (key: string) => key.split('/')[0]
    const name = (key: string) => key.split('/').at(-1)
    const gone = Object.keys(writes).filter((k) => writes[k] === null && beforeOf(k) !== null)
    const come = Object.keys(writes).filter((k) => writes[k] !== null && beforeOf(k) === null)
    for (const to of come) {
      const like = (k: string) => area(k) === area(to) && name(k) === name(to)
      const from = gone.filter(like)
      if (from.length === 1 && come.filter(like).length === 1) moved.set(to, from[0] as string)
    }
    if (typed.length === 0 && moved.size === 0) {
      for (const [key, text] of Object.entries(writes)) out.set(key, asFiles(key, text))
      return { said: out, moved }
    }
    const shared = await sharedDefinitions(handle)
    const unfiled = typed.includes(WORKSPACE_LANGUAGES) && !shared.has(WORKSPACE_LANGUAGES)
    if (unfiled) shared.set(WORKSPACE_LANGUAGES, await mainLanguagesFile(handle))
    const merged = new Map(shared)
    for (const [key, text] of Object.entries(writes))
      if (isDefinitionKey(key)) {
        if (text === null) merged.delete(key)
        else merged.set(key, text)
      }
    const over = async <T>(use: (was: DefinitionTree) => Promise<T>) =>
      main && !unfiled ? use(await main.get()) : inTree(shared, use)
    const noFile = await typesInMain(handle)
    await over((was) =>
      inTree(merged, (now) => {
        // A type is known by its key, so one renamed is moved too, and another of its name is not it.
        const [before, after] = [identitiesOf(was), identitiesOf(now)]
        const known = new Set([...before.values(), ...after.values()].map(({ path }) => path))
        for (const [to, from] of moved) if (known.has(to) || known.has(from)) moved.delete(to)
        const moves = movesBetween(before, after)
        for (const [from, to] of moves)
          if (gone.includes(from) && come.includes(to) && known.has(to)) moved.set(to, from)
        // One renamed to a name another had is told at that one's file.
        const movedFrom = new Set([
          ...moved.values(),
          ...gone.filter((key) => known.has(key) && moves.has(key)),
        ])
        const came = cameFrom(before, after)
        for (const [key, text] of Object.entries(writes)) {
          if (movedFrom.has(key)) {
            out.set(key, [])
            continue
          }
          const deleted = text === null ? noFile.get(unfiledAt(key) ?? '') : undefined
          if (deleted) {
            out.set(key, describeDefinitionChange(shown(key), unfiledSaid(deleted), null))
            continue
          }
          const from = moved.get(key) ?? key
          if (!typed.includes(key)) {
            out.set(key, asFiles(key, text, from))
            continue
          }
          const { from: held, replaced } = came(key)
          const of = held === key ? from : held
          const there =
            of !== null && (beforeOf(of) !== null || (unfiled && key === WORKSPACE_LANGUAGES))
          const says = text === null ? null : saidOf(now, key)
          const left =
            !there && says?.what === 'type' && noFile.get(normaliseUuid(says.value.key ?? ''))
          if (left && says) {
            const { alias, name } = left.type
            const held = { ...says, value: { ...says.value, alias, name } } as DefinitionSaid
            out.set(key, describeDefinitionChange(shown(key), held, says))
            continue
          }
          const said = there ? saidOf(was, of) : null
          if (said === undefined || says === undefined || (!said && !says)) {
            out.set(key, asFiles(key, text, from))
            continue
          }
          const goes = replaced ? saidOf(was, key) : undefined
          out.set(key, [
            ...describeDefinitionChange(shown(key), said, says),
            ...(goes ? describeDefinitionChange(shown(key), goes, null) : []),
          ])
        }
      }),
    )
    return { said: out, moved }
  }

  /**
   * Main's files of a publish as they are and as they are to be, each written under another name
   * until it has committed (story 1098).
   */
  function readied(
    undo: MergeUndo,
    database: string | undefined,
    entries: ReadonlyArray<readonly [key: string, after: string | null]>,
    ready: ReadyPublicFiles | undefined,
  ): FileChange[] {
    const files = entries.map(([key, after]) => {
      const before = laid.getStore()?.get(key)
      return { key, before: before === undefined ? saidOnDisk(config, key) : before, after }
    })
    if (undo.rehearsing) return files
    const since = files.find(
      ({ key, before, after }) =>
        before !== null &&
        heldAsBytes(key, before) &&
        before !== after &&
        !laid.getStore()?.has(key) &&
        !ready?.keeps(before),
    )
    if (since)
      throw new FileMergeRefused(
        `${since.key} was changed on the site’s server as this began, so nothing was changed. Try it again.`,
      )
    let prepared = files
    undo.keep(() => {
      try {
        const done = prepareFiles(config, files, preparedId(database, crypto.randomUUID()), ready)
        prepared = done.files
        return Object.assign(done.remove, { file: true as const })
      } catch (error) {
        if (!(error instanceof NotPrepared)) throw error
        logger('publish').error('{file} could not be written: {error}', {
          file: error.file,
          error: String(error.cause),
        })
        throw new FileMergeRefused(
          `${relative(config.siteDir, error.file)} can't be written on the site's server, so nothing was changed.`,
        )
      }
    })
    return prepared
  }

  const sharedTextNow = async (key: string): Promise<string | null> => {
    // Stories 392, 544: the dictionary and the settings are rows, read as a workspace's file holds them.
    if (isDatabaseFile(key)) return databaseFileText(db, key)
    await readAhead([key])
    return sharedText(key, await sharedFiles())
  }
  /** Story 895: a file as Main has it, read in a transaction; undefined where it is not one Main keeps. */
  const standsAt = async (
    key: string,
    handle: Db,
  ): Promise<{ text: string | null } | undefined> => {
    if (isDatabaseFile(key)) return { text: await databaseFileText(handle, key) }
    if (isDefinitionKey(key)) {
      const text = (await sharedDefinitions(handle)).get(key) ?? sharedText(key, new Map())
      return {
        text: text ?? (key === WORKSPACE_LANGUAGES ? await mainLanguagesFile(handle) : null),
      }
    }
    await readAhead([key])
    return areaOf(key) ? { text: sharedText(key, new Map()) } : undefined
  }
  /** Main's text a workspace's file is compared with: its languages, where Main has no file of them. */
  const mainFor = async (
    { path, base }: { path: string; base: string | null },
    text: string | null,
    handle: Db = db,
  ) =>
    text !== null || base === null
      ? text
      : path === WORKSPACE_LANGUAGES
        ? mainLanguagesFile(handle)
        : unfiledAt(path)
          ? unfiledNow((await typesInMain(handle)).get(unfiledAt(path) as string))
          : null
  /** Story 679: see `fileAgainstMain` below. */
  async function fileAgainstMain(
    workspaceId: number,
    path: string,
  ): Promise<FileAgainstMain | undefined> {
    const said = keyFor(path)
    if (said.startsWith('site/') || !isPlainFilePath(said)) return undefined
    const { changes, moved, own, toOwn, close } = await places.placed(db, workspaceId)
    try {
      const key = moved.get(said) ?? said
      const change = changes.find((c) => c.path === key)
      if (!change) return undefined
      // One the workspace moved began where Main has it, and is shown as it is there.
      const from = [...own].find(([, to]) => to.path === key)?.[0] ?? key
      const began = changes.find((c) => c.path === from) ?? change
      const main = await mainFor(began, await sharedTextNow(from))
      const as = (text: string | null) => (text === null ? null : toOwn(from, text))
      const now = as(main)
      const [base, mine] = [
        atVersionOf(key, as(began.base), now),
        atVersionOf(key, change.now, now),
      ]
      return { key, base, mine, now, behind: now !== base, from, main }
    } finally {
      close()
    }
  }

  /** A file brought up to Main's: where the workspace moved it, what it began from is where Main has it. */
  const bring = async (
    store: WorkspaceFileRepository,
    workspaceId: number,
    { key, from, main }: Pick<FileAgainstMain, 'key' | 'from' | 'main'>,
    text: string | null,
  ) => {
    if (from === key) return store.rebase(workspaceId, key, main, text)
    await store.rebase(workspaceId, from, main, null)
    await store.rebase(workspaceId, key, null, text)
  }

  /** What Main moved is moved in the workspace, before one of its files is written on its own. */
  const settled = (workspace: WorkspaceScope) =>
    db.locks.withLock(Locks.Schema, () =>
      db.transaction(async (tx) => {
        if (
          (await places.settle(tx, workspace.id)) &&
          (await new WorkspaceRepository(tx).schemaBuilt(workspace.id))
        )
          await build(workspace, tx)
      }),
    )

  /** Story 679: one file merged as *Update from Main* merges it; undefined where it does not. */
  async function mergedForUpdate(found: {
    key: string
    base: string | null
    mine: string | null
    now: string | null
  }): Promise<{ text: string | null } | undefined> {
    const shared = lazyTree(() => sharedDefinitions())
    try {
      const tree = definedKindOfKey(found.key) ? await shared.get() : undefined
      return mergeOf(found.key, found.base, found.mine, found.now, 'update', tree)
    } finally {
      shared.close()
    }
  }

  /**
   * Story 730: a file two workspaces changed, by line; a type its lines do not merge, as a
   * type, where neither side's word is taken over the other's: merged from either side it
   * must come out the same.
   */
  async function mergedWithCopy(
    key: string,
    base: string | null,
    mine: string | null,
    theirs: string | null,
  ): Promise<{ text: string | null } | undefined> {
    ;[base, theirs] = [atVersionOf(key, base, mine), atVersionOf(key, theirs, mine)]
    if (!isDatabaseFile(key)) {
      const byLine = mergeFile(base, mine, theirs)
      const reads = !byLine?.text || !isDefinitionKey(key) || !unreadable(key, byLine.text)
      if (byLine && reads) return byLine
      if (!definedKindOfKey(key)) return undefined
    }
    const one = await mergedForUpdate({ key, base, mine: theirs, now: mine })
    const other = await mergedForUpdate({ key, base, mine, now: theirs })
    const lines = (merged: { text: string | null }) => (merged.text ?? '').split('\n').sort().join()
    return one && other && lines(one) === lines(other) ? one : undefined
  }

  /** Story 837: the types nothing draws once these are written, by the template each took away. */
  function undrawnTypes(
    writes: Record<string, string | null>,
    items: readonly ChangeItem[],
  ): Map<string, string> {
    const typeOf = (key: string) =>
      key.startsWith('components/') ? templateTypeOf(key.slice('components/'.length)) : undefined
    const removed = Object.keys(writes).filter((key) => writes[key] === null && typeOf(key))
    if (removed.length === 0) return new Map()
    const files = layOver(
      new Map(
        [...filesOfArea(areas.find((a) => a.prefix === 'components/') as FileArea)].map(
          ([path, text]) => [`components/${path}`, text] as const,
        ),
      ),
      (key) => key,
    )
    for (const [key, text] of Object.entries(writes))
      if (text === null) files.delete(key)
      else files.set(key, text)
    const drawn = new Set([...files.keys()].flatMap((key) => typeOf(key) ?? []))
    // A type renamed with its template is drawn under its new name.
    const renamed = new Map(
      items.flatMap((i) => (i.kind === 'type-renamed' && i.type ? [[i.subject, i.type]] : [])),
    )
    return new Map(
      removed.flatMap((key) => {
        const type = typeOf(key) as string
        return drawn.has(type) || drawn.has(renamed.get(type) ?? type) ? [] : [[key, type] as const]
      }),
    )
  }

  /** Whether an open workspace but `except` changed the file Main has at `path`, wherever it was then. */
  async function changedElsewhere(handle: Db, path: string, except?: number): Promise<boolean> {
    if (await new WorkspaceFileRepository(handle).changedInOpenWorkspace(path, except)) return true
    if (!definedKindOfKey(path)) return false
    const open = (await new WorkspaceRepository(handle).all()).filter(
      (w) => w.state === 'open' && w.id !== except,
    )
    for (const { id } of open) {
      const { changes, moved, close } = await places.placed(handle, id)
      close()
      if (moved.size > 0 && changes.some((c) => c.path === path)) return true
    }
    return false
  }

  /** Each changed file merged with Main's now: what would be written, and what conflicts. */
  async function planOf(workspaceId: number, handle: Db): Promise<FileMergePlan> {
    const { own, toMain, toOwn, close, ...standing } = await places.placed(handle, workspaceId)
    try {
      return await planOver(workspaceId, handle, { own, toMain, toOwn, changes: standing.changes })
    } finally {
      close()
    }
  }

  async function planOver(
    workspaceId: number,
    handle: Db,
    { own, toMain, toOwn, changes: held }: Pick<Placed, 'own' | 'toMain' | 'toOwn' | 'changes'>,
  ): Promise<FileMergePlan> {
    // Story 674: a workflow is set in Main; a copy a workspace holds from before is never merged.
    const changes = held.filter((c) => !isWorkflowKey(c.path))
    const thereNow = new Map(changes.map((c) => [c.path, textIfKept(c, 'now')]))
    const arrived = new Set([...own.values()].map(({ path }) => path))
    const gone: string[] = []
    const answers = new Map(
      changes.length === 0
        ? []
        : (await new WorkspaceGoLiveRepository(handle).answers(workspaceId)).flatMap((a) =>
            a.kind === 'file' ? [[a.key, a] as const] : [],
          ),
    )
    const schema = await sharedFiles(handle)
    await readAhead(changes.map((c) => c.path))
    // Stories 392, 544: the dictionary and the settings are rows, read as the workspace's file holds them.
    const rows = new Map<string, string | null>()
    for (const c of changes)
      if (isDatabaseFile(c.path)) {
        const before = laid.getStore()?.get(c.path)
        rows.set(c.path, before === undefined ? await databaseFileText(handle, c.path) : before)
      }
    // Story 888: Main's languages, where it has no file of them, as the workspace began from them.
    const languages = changes.find((c) => c.path === WORKSPACE_LANGUAGES && !c.lost)
    const unfiled =
      languages && sharedText(WORKSPACE_LANGUAGES, schema) === null
        ? await mainLanguagesFile(handle)
        : null
    const noFile = changes.some((c) => unfiledAt(c.path)) ? await typesInMain(handle) : undefined
    const nowOf = (key: string) =>
      isDatabaseFile(key)
        ? (rows.get(key) ?? null)
        : unfiledAt(key)
          ? unfiledNow(noFile?.get(unfiledAt(key) as string))
          : key === WORKSPACE_LANGUAGES && languages?.base
            ? (sharedText(key, schema) ?? unfiled)
            : sharedText(key, schema)
    const writes: Record<string, string | null> = {}
    const conflicts: FileConflict[] = []
    const locked = contentLocked(config)
    const overwritten: Array<{ path: string; count: number }> = []
    // Story 481: a key that names no one place inside the site is never read or written.
    const misplaced = changes.filter((c) => !isPlainFilePath(c.path)).map((c) => c.path)
    const lost = changes.filter((c) => c.lost && !misplaced.includes(c.path))
    let change: ChangeClass = 'none'
    let published: Awaited<ReturnType<typeof languagesPublished>> | undefined
    const shared = lazyTree(() => sharedDefinitions(handle))
    try {
      for (const held of changes) {
        if (misplaced.includes(held.path) || lost.includes(held)) continue
        // One the workspace moved is told where Main has it.
        if (arrived.has(held.path)) continue
        const now = nowOf(held.path)
        const to = own.get(held.path)?.path ?? held.path
        const there = thereNow.get(to) ?? null
        const mine = there === null || own.size === 0 ? there : toMain(to, there)
        const c =
          held.path === SITE_SETTINGS_FILE
            ? {
                ...held,
                base: atVersionOf(held.path, held.base, now),
                now: atVersionOf(held.path, held.now, now),
              }
            : { ...held, now: mine }
        if (held.base !== null && there === null && now === null && !isDatabaseFile(held.path))
          gone.push(held.path)
        const definition = isDefinitionKey(c.path)
        const tree = definedKindOfKey(c.path) ? await shared.get() : undefined
        const deleted = to !== held.path && now === null
        let merged = deleted ? undefined : mergeOf(c.path, c.base, c.now, now, 'merge', tree)
        // Story 544: a locked site takes its settings whole from where content is made,
        // once someone accepts it; otherwise the change goes back.
        if (!merged && locked && isSettingsFile(c.path)) {
          const taken = (c.path === SETTINGS_SYNONYMS_FILE ? mergeSynonyms : mergeKeyedLines)(
            c.base,
            c.now,
            now,
            { prefer: 'mine' },
          )
          if (taken) {
            merged = taken
            overwritten.push({
              path: c.path,
              count: Math.max(1, keyedConflicts(c.base, c.now, now).length),
            })
          }
        }
        // Story 789: settled with the workspace it went live after, while its text stands.
        const settled = merged ? undefined : answers.get(to)
        if (settled && settled.theirs === valueHash(now))
          merged = { text: takingFile(c.path, c.base, c.now, now, settled.take) }
        if (!merged) {
          const shownThere = (text: string | null) => text && toOwn(c.path, text)
          const mineThere = own.size === 0 ? c.now : there
          conflicts.push({
            path: shown(to),
            definition,
            base: shownThere(c.base),
            mine: mineThere,
            theirs: shownThere(now),
            against: shownAs(mineThere, shownThere(now)),
            ...(otherTypeOf(c.path, c.base, c.now, now, tree) ? { otherType: true } : {}),
          })
          continue
        }
        if (held === languages && merged.text !== null) {
          published = await languagesPublished({
            base: c.base,
            mine: c.now,
            now: now ?? unfiled ?? '',
            merged: merged.text,
            imported: () => importedLanguages(handle, workspaceId),
          })
          merged = { text: published.text }
        }
        if (own.size > 0 && merged.text !== null)
          merged = { text: merged.text === c.now ? there : toOwn(c.path, merged.text) }
        if (to !== c.path) {
          writes[to] = merged.text
          writes[c.path] = null
        } else if (merged.text !== now) writes[c.path] = merged.text
        if (!definition) continue
        const cls = (c.class ?? 'additive') as ChangeClass
        if (RANK[cls] > RANK[change]) change = cls
      }
      // What Main alone has that names a type the workspace moved.
      if (own.size > 0)
        for (const [path, text] of [
          ...(await sharedCopied(handle)),
          ...(await sharedDefinitions(handle)),
        ]) {
          if (!/\.tsx?$/.test(path) || own.has(path) || thereNow.has(path) || path in writes)
            continue
          const next = toOwn(path, text)
          if (next !== text) writes[path] = next
        }
    } finally {
      shared.close()
    }
    const languagesOut =
      published && published.removed.length > 0
        ? await languagesTakenOut(handle, workspaceId, published, languages?.base ?? null, writes)
        : undefined
    const befores: Record<string, string | null> = {}
    for (const key of Object.keys(writes)) befores[key] = nowOf(key)
    // What each written file's change is, against Main now, and what it takes from pages.
    const named = (key: string) => ({
      path: shown(key),
      name: key.endsWith('languages.ts')
        ? 'the languages'
        : fileName(writes[key] ?? befores[key] ?? null, key),
    })
    const { said: says } = await describeWrites(handle, writes, nowOf, shared).finally(shared.close)
    const described = [...says].flatMap(([key, items]) =>
      items
        // One an import did not bring is still Main's.
        .filter((i) => i.kind !== 'language-removed' || !published?.lacked.includes(i.subject))
        .map((item) => ({ ...item, file: named(key) })),
    )
    const undrawn = undrawnTypes(writes, described)
    const costed: FileMergePlan['items'] = await withLosses(
      handle,
      described.map((item) => {
        const template = item.kind === 'file-removed' ? undrawn.get(item.subject) : undefined
        const draws =
          ['file-removed', 'file-moved'].includes(item.kind) &&
          item.subject.startsWith('components/')
            ? templateTypeOf(item.subject.slice('components/'.length))
            : undefined
        return { ...item, ...(template ? { template } : {}), ...(draws ? { draws } : {}) }
      }),
      workspaceId,
      async () =>
        inTree(
          await sharedDefinitions(handle),
          ({ loaded }) => siteFormsIn(config.componentsDir, loaded.set).forms,
        ),
    )
    for (const { path, count } of overwritten)
      costed.push({
        id: `settings-overwritten:${path}`,
        kind: 'settings-overwritten',
        class: 'none',
        subject: path,
        accept: true,
        file: named(path),
        says: `${settingsLabel(path)}: ${count} ${isTableRowsFile(path) ? 'row(s)' : 'setting(s)'} here differ from the change's, which replace them.`,
      })
    for (const { path, says } of await tableRowsLeftOut(handle))
      costed.push({
        id: `rows-left-out:${path}`,
        kind: 'rows-left-out',
        class: 'none',
        subject: path,
        accept: false,
        says,
      })
    for (const path of gone)
      costed.push({
        id: `gone-from-main:${shown(path)}`,
        kind: 'gone-from-main',
        class: 'none',
        subject: shown(path),
        accept: false,
        says: `${shown(path)} is already gone from Main.`,
      })
    if (published || SETTINGS_SYNONYMS_FILE in writes)
      for (const { isoCode, says } of await synonymsLeftBy(
        handle,
        writes,
        published?.removed ?? [],
      ))
        costed.push({
          id: `synonyms-without-language:${isoCode}`,
          kind: 'synonyms-without-language',
          class: 'none',
          subject: isoCode,
          accept: true,
          says,
        })
    const components = await componentProblems(writes)
    const routed = Object.keys(writes).filter(isRoutePath)
    for (const address of components.lost)
      costed.push({
        id: lostItem(address),
        kind: 'route-removed',
        class: CHANGE_CLASSES['route-removed'],
        subject: address,
        accept: true,
        ...(routed.length === 1 ? { file: named(routed[0] as string) } : {}),
        says: lostWords(
          address,
          components.routes.find((one) => one.address === address)?.files ?? [],
        ),
      })
    for (const found of costed) {
      // Story 769: a route module gone or moved costs the addresses it answered, said as those.
      if (['file-removed', 'file-moved'].includes(found.kind) && isRoutePath(found.subject))
        found.accept = false
    }
    for (const found of costed)
      if (RANK[found.class as ChangeClass] > RANK[change]) change = found.class as ChangeClass
    // What Main's definitions would refuse of the merged ones, found before anything is written.
    const definitions = definitionWrites(writes)
    const leftOut: string[] = []
    const refusals: string[] = misplaced.map(
      (path) =>
        `${JSON.stringify(path)} is not written as one place inside the site, so it is not published. Discard it from the workspace.`,
    )
    refusals.push(...(languagesOut?.refusals ?? []))
    for (const [key, text] of Object.entries(writes)) {
      const target = text === null || misplaced.includes(key) ? undefined : targetOf(key)
      const place = target && relative(config.siteDir, target).split(sep).join('/')
      const why = target && inTheWay(target, !place || place.startsWith('..') ? key : place)
      if (why) refusals.push(why)
    }
    refusals.push(
      ...publicInTheWay(
        writes,
        publicFilesIn(config.publicDir).map((path) => `${PUBLIC_FILES}${path}`),
      ),
    )
    refusals.push(...lost.map(lostTextWords))
    // Story 549: rows for a table this site does not have yet wait for its code.
    for (const [key, text] of Object.entries(writes)) {
      const refused = text === null ? undefined : tableRowsRefusal(handle, key)
      if (refused) refusals.push(refused)
    }
    const words = writes[WORKSPACE_DICTIONARY]
    if (typeof words === 'string') refusals.push(...dictionaryRefusals(words))
    // A definition removed that another open workspace changed, as a Main delete is refused.
    for (const [key, text] of definitions)
      if (
        text === null &&
        // One moved or renamed says nothing here: it is told where it is now.
        says.get(key)?.length !== 0 &&
        (await changedElsewhere(handle, key, workspaceId))
      )
        refusals.push(
          `The definition ${shown(key)} is being changed in another workspace, so it cannot be removed until that work is published or discarded.`,
        )
    const leaving = await leavingWith(handle, workspaceId)
    const inUse: TypeInUse[] = []
    const waiting: TypeInUse[] = []
    for (const found of costed)
      if (found.kind === 'type-retired' && found.type) {
        const { keep, wait } = await usesOfTypes(
          handle,
          found.type,
          await typesNamed(handle, found.type),
          {
            leaving,
            blocks: { publishing: workspaceId },
          },
        )
        inUse.push(...keep)
        waiting.push(...wait)
        found.says = [found.says, ...wait.map((one) => typeWaitedFor(one))].join(' ')
      }
    if (definitions.length > 0 && conflicts.length === 0 && !languagesOut?.refusals.length)
      await inTree((await mergedDefinitions(handle, definitions, change)).files, async (tree) => {
        const written = new Set(definitions.map(([key]) => key))
        const found = await beside(handle, tree, () => sharedDefinitions(handle), written)
        refusals.push(...shownProblems(tree, refusalWords({ problems: found.stops })))
        leftOut.push(...shownProblems(tree, leftOutWords(found.left)))
      })
    return {
      writes,
      conflicts,
      problems: components.problems,
      brokenBefore: [...components.brokenBefore, ...leftOut],
      heldBack: components.heldBack ?? [],
      routes: components.routes,
      ...(await mergedMiddleware(
        handle,
        workspaceId,
        writes,
        components.middleware,
        components.middlewareBefore,
      )),
      refusals,
      ...(inUse.length > 0 ? { inUse } : {}),
      ...(waiting.length > 0 ? { waiting } : {}),
      change,
      items: costed,
      befores,
      leaving,
      ...(languagesOut ? { languages: languagesOut.gone, domains: languagesOut.domains } : {}),
    }
  }

  /** Story 910: the synonyms a publish leaves for a language that Main will not have. */
  async function synonymsLeftBy(
    handle: Db,
    writes: Readonly<Record<string, string | null>>,
    removed: readonly SchemaLanguage[],
  ) {
    // In a release, Main as those published before this one leave it.
    const over = laid.getStore()
    const inFile = (text: string | null | undefined) =>
      (text ? languagesIn(WORKSPACE_LANGUAGES, text) : undefined)?.map((l) => l.iso)
    const here =
      inFile(over?.get(WORKSPACE_LANGUAGES)) ??
      (await new LanguageRepository(handle).all()).map((l) => l.isoCode)
    const laidNow = over?.get(SETTINGS_SYNONYMS_FILE)
    const now =
      laidNow === undefined ? await databaseFileText(handle, SETTINGS_SYNONYMS_FILE) : laidNow
    const next = writes[SETTINGS_SYNONYMS_FILE]
    return synonymsLeft(
      { synonyms: now, languages: here },
      {
        synonyms: next === undefined ? now : next,
        languages: [...here, ...(inFile(writes[WORKSPACE_LANGUAGES]) ?? [])].filter(
          (iso) => !removed.some((l) => sameIso(l.iso, iso)),
        ),
      },
    )
  }

  /** What deleting the languages a workspace removed changes in Main's files beside, laid in `writes`. */
  async function languagesTakenOut(
    handle: Db,
    workspaceId: number | undefined,
    { removed, text }: { removed: readonly SchemaLanguage[]; text: string },
    base: string | null,
    writes: Record<string, string | null>,
  ) {
    const { gone, refusals } = await languagesGoing(
      handle,
      workspaceId,
      { removed, base, text },
      handle !== db,
    )
    const isoCodes = removed.map((l) => l.iso)
    const { files } = await mergedDefinitions(handle, definitionWrites(writes), 'none')
    const still = [...(languagesIn(WORKSPACE_LANGUAGES, text) ?? []), ...removed]
    files.set(WORKSPACE_LANGUAGES, writeLanguagesFile(still.map(toInput), text))
    const groups = await inTree(files, (tree) => groupFilesWithout(tree, isoCodes))
    Object.assign(writes, groups.writes)
    refusals.push(...groups.refusals)
    let domains: LanguageEdit | undefined
    try {
      if (config.schemaWritable && existsSync(config.schemaDir))
        domains = domainsWithout(config, isoCodes)
    } catch (error) {
      if (!(error instanceof DefinitionWriteError)) throw error
      refusals.push(error.message)
    }
    return { gone, refusals, domains }
  }

  /** What this server does after files are published, with what the caller does. */
  const handsWith = (more: WorkHands<MainFiles> | undefined): WorkHands<MainFiles> => ({
    steps: {
      ...filesHands({
        dirs: () => config,
        store: config.schemaStore,
        bytes: publicBytes,
        sendAll:
          config.schemaStore &&
          (async () =>
            void (await publishSchema(config.schemaStore as SchemaStore, config.schemaDir))),
      }).steps,
      ...afterFilesHands({
        db,
        ...boot,
        restartPending: (reason) => markRestartPending(config.siteDir, reason),
      }).steps,
      ...more?.steps,
    },
  })

  async function applyOf(
    tx: Db,
    plan: FileMergePlan,
    undo: MergeUndo,
    /** Whether open workspaces are told of its files, and what does that and removes media files. */
    follows: {
      told?: boolean
      hands?: WorkHands<MainFiles>
      /** Its public files, made ready before `tx` began. */
      ready?: ReadyPublicFiles
    },
  ): Promise<{
    after(): Promise<void>
    afterPages(): Promise<void>
    /** Story 1063: refuses what blocks still use of the types taken away, once every item is as it will be. */
    typesFree(): Promise<void>
    mediaSaid?: ReturnType<typeof mediaPoliciesIn>
    atEnd(): Promise<void>
    /** Runs `work` on Main with these files as they are to be. */
    withFiles<T>(work: () => Promise<T>): Promise<T>
    items: ChangeItemInput[]
  }> {
    const misplaced = Object.keys(plan.writes).find((key) => !isPlainFilePath(key))
    if (misplaced !== undefined)
      throw new FileMergeRefused(
        `${JSON.stringify(misplaced)} is not written as one place inside the site, so nothing is published.`,
      )
    const writing: Array<[string, string | null]> = []
    if (
      !plan.onTopOf?.length &&
      Object.keys(plan.writes).some((key) => !isDatabaseFile(key)) &&
      (await filesWaiting(tx))
    )
      throw new FileMergeRefused(STILL_PLACING)
    // Each file as the change records it (story 381): its text before and after.
    const { said: described, moved } = await describeWrites(
      tx,
      plan.writes,
      (key) => plan.befores[key] ?? null,
    )
    const items: ChangeItemInput[] = Object.entries(plan.writes).map(([key, text]) => {
      const before = plan.befores[key] ?? null
      const own = described.get(key) ?? []
      return {
        path: key,
        kind: before === null ? 'file-added' : text === null ? 'file-removed' : 'file-changed',
        class: own.reduce<ChangeClass>(
          (worst, i) => costlier(worst, i.class),
          key === WORKSPACE_LANGUAGES && plan.languages?.some((l) => l.inUse)
            ? CHANGE_CLASSES['language-values-dropped']
            : 'none',
        ),
        before,
        after: text,
      }
    })
    const leaving = plan.leaving ?? new Set<string>()
    const merging = plan.workspace
      ? await new WorkspaceRepository(tx).byKey(plan.workspace)
      : undefined
    const retiring = new Map<string, Awaited<ReturnType<typeof typesNamed>>>()
    for (const { kind, type } of [...described.values()].flat()) {
      if (kind !== 'type-retired' || !type) continue
      const types = await typesNamed(tx, type)
      retiring.set(type, types)
      const { keep } = await usesOfTypes(tx, type, types, { leaving })
      const made = keep.find((one) => !one.blocks)
      if (made) throw new TypeInUseRefused(made)
    }
    const definitions = definitionWrites(plan.writes)
    let folders: MovedFolder[] = []
    // Story 900: the languages it adds, which undoing it takes out again.
    if (plan.writes[WORKSPACE_LANGUAGES]) {
      const here = await new LanguageRepository(tx).all()
      for (const { iso, name } of languagesIn(
        WORKSPACE_LANGUAGES,
        plan.writes[WORKSPACE_LANGUAGES],
      ) ?? [])
        if (!here.some((l) => sameIso(l.isoCode, iso))) items.push(languageAdded(iso, name))
    }
    if (definitions.length > 0) {
      // Story 1004: what is there but can't be read is never taken for deleted.
      const unread = folderNameFindings(config).passedOver.find((file) => file.endsWith('.ts'))
      if (unread) throw new FileMergeRefused(`${unread} ${PASSED_OVER}, then publish.`)
      // Story 1001: under the lock, as another server may have published while this one waited.
      // Not a refusal of the merge's own, so one that goes live by its time is tried again.
      const current = await currentSchemaState(tx)
      if (compareStates(boot.nodeState, current) < 0)
        throw await behindError(tx, boot.nodeState, current)
      const held = filesHeldBack(config)
      if (held) throw new FileMergeRefused(held)
      if (await definitionsOut(tx))
        throw new FileMergeRefused(
          `Nothing was published: ${(await wholeFolders(tx, config)) ?? CHANGED_MEANWHILE}`,
        )
      const { files, next, settings } = await mergedDefinitions(tx, definitions, plan.change)
      plan.versioned = [settings, files.get(settings) ?? null]
      folders = await foldersGone(tx, moved, new Set(files.keys()))
      await moveFolders(tx, folders)
      const written = new Set(definitions.map(([key]) => key))
      const report = await inTree(files, async (tree) => {
        const found = await beside(tx, tree, () => sharedDefinitions(tx), written)
        if (found.stops.length > 0)
          return emptySyncReport('refused', {
            reason: 'the schema has problems',
            problems: found.stops,
          })
        const noFile = new Set([...found.noFile, ...(await unfiledTypes(tx)).keys()])
        const report = await syncSchema(
          tx,
          found.loaded,
          { nodeId: boot.nodeId, version: next, revision: config.schemaRevision },
          {
            ...syncOptionsFor(config),
            leaving,
            unfiled: new Set(
              [...(await typesInMain(tx)).values()]
                .filter((one) => noFile.has(one.key) && plan.writes[unfiledPlace(one)] !== null)
                .map(({ key }) => key),
            ),
            running: true,
            blocksLater: true,
            ...(merging ? { remade: await remadeIn(tx, merging.id) } : {}),
          },
        )
        if (report.action !== 'applied') return report
        const landed = definitions.flatMap(([key, text]) =>
          text !== null && (plan.befores[key] ?? null) === null ? [tree.fileOf(key)] : [],
        )
        await placeByFiles(tx, { ...tree.dirs, writable: false }, tree.loaded, new Set(landed))
        return report
      })
      if (report.action === 'skipped-older') {
        const { why } = await behindError(tx, boot.nodeState, await currentSchemaState(tx))
        throw new FileMergeRefused(behindSays(why))
      }
      if (report.action !== 'applied')
        throw new FileMergeRefused(
          `Main's definitions would not take the workspace's: ${refusalWords(report).join(' ')}`,
        )
      // The merge runs the new state from here, or its own page writes are refused; everybody
      // else does once it has committed (story 1260).
      undo.keep(() => {
        const moves = movesOn(boot.nodeState, { version: next, revision: config.schemaRevision })
        return Object.assign(moves.back, { made: moves.made })
      })
      if (existsSync(config.schemaDir) && config.schemaWritable) {
        const raised = files.get(settings) ?? null
        // A type's file under `components/` is written with the other components.
        writing.push(
          ...definitions.filter(
            ([key]) => key.startsWith(WORKSPACE_SCHEMA_PREFIX) && key !== settings,
          ),
          [settings, raised],
        )
        // The site's list has the version it raises with the rest of it, not at the next comparison.
        const list = new SiteFileRepository(tx)
        if ((await list.currentTree()) !== undefined) await list.set([[settings, raised]])
      }
    }
    if (plan.workspace) await mergeTurnedOff(tx, plan.workspace)
    writing.push(...Object.entries(plan.writes).filter(([key]) => areaOf(key)))
    // Story 392: the dictionary goes into Main's rows, with the merge; story 544: the
    // settings once the pages are in, as they name media the workspace made.
    const dictionary = plan.writes[WORKSPACE_DICTIONARY]
    if (typeof dictionary === 'string') {
      await applyDictionaryLines(tx, dictionary)
      // Its words are in the pages every server holds.
      await appendCacheInstruction(tx, { kind: 'content', payload: { dictionary: true } })
    }
    const settings = inApplyOrder(
      tx,
      Object.entries(plan.writes).filter(([key]) => isSettingsFile(key)),
    )
    const views = Object.keys(plan.writes).some((key) => key.startsWith('components/'))
    if (plan.domains)
      writing.push([
        `site/${relative(config.siteDir, plan.domains.file).split(sep).join('/')}`,
        plan.domains.after,
      ])
    // One the site's code imports reads its settings only as the site starts.
    const restart = settings
      .flatMap(([key]) => extensionOfSettingsFile(key) ?? [])
      .filter((id) => importedBySite(config, id))
    const { restarts: code, installs } = publishedCode(plan.writes, plan.befores)
    const packages = foldersInstalled(installs)
    const following: MainFiles = {
      files: readied(undo, await databaseId(tx), writing, follows.ready),
      emptied: folders.map(({ dir, from }) => `${dir}/${from.join('/')}`),
      settings: settings.map(([key]) => key),
      restart,
      ...(code.length > 0 ? { code } : {}),
      ...(packages.length > 0 ? { packages } : {}),
      ...(views ? { views } : {}),
      ...(follows.told ? { told: Object.keys(plan.writes) } : {}),
    }
    const noted =
      Object.keys(plan.writes).length > 0 ? await noteWork(tx, MAIN_FILES, following) : undefined
    if (packages.length > 0) await notePackages(tx, config.siteDir, packages)
    const mediaAccess = plan.writes[SETTINGS_MEDIA_ACCESS_FILE]
    return {
      items,
      ...(mediaAccess ? { mediaSaid: mediaPoliciesIn(mediaAccess) } : {}),
      async typesFree() {
        for (const [type, types] of retiring) {
          const { keep } = await usesOfTypes(tx, type, types, {
            ...(merging ? { blocks: { except: merging.id } } : {}),
          })
          const blocks = keep.find((one) => one.blocks)
          if (blocks) throw new TypeInUseRefused(blocks)
        }
      },
      async atEnd() {
        const languages = new LanguageRepository(tx)
        const media: string[] = []
        for (const { isoCode } of plan.languages ?? [])
          media.push(...(await languages.drop(isoCode)))
        if (media.length > 0 && noted !== undefined)
          await new UnfinishedWorkRepository(tx).amend(noted, { payload: { ...following, media } })
      },
      withFiles: (work) => over(new Map(writing), work),
      async afterPages() {
        for (const [key, text] of settings)
          await applyDatabaseFile(tx, key, text, plan.befores[key] ?? null)
      },
      async after() {
        if (noted === undefined) return
        const end = await finishWork(db, MAIN_FILES, handsWith(follows.hands), noted)
        if (end === 'failed') throw new Error('It is noted, and tried again.')
      },
    }
  }

  /**
   * Story 900: what undoing a change writes, with the languages it added taken out of the files
   * that name them; `languages` go from Main with what they hold.
   */
  async function undone(
    handle: Db,
    files: ReadonlyArray<{ path: string; before: string | null; after: string | null }>,
    added: readonly string[],
  ): Promise<UndonePlan> {
    const writes: Record<string, string | null> = {}
    const befores: Record<string, string | null> = {}
    const unfiled = files.find(({ path }) => unfiledAt(path))
    if (unfiled)
      return {
        writes,
        befores,
        languages: [],
        refusals: [unfiledNotBack(fileName(unfiled.before, unfiled.path))],
      }
    for (const { path, before, after } of files) {
      writes[path] = before
      befores[path] = after
    }
    const file = files.find((f) => f.path === WORKSPACE_LANGUAGES)
    if (!file) return { writes, befores, languages: [], refusals: [] }
    const { text, taken } = await languagesPutBack(handle, file, added)
    writes[WORKSPACE_LANGUAGES] = text
    if (text === null || taken.length === 0) return { writes, befores, languages: [], refusals: [] }
    const { gone, refusals, domains } = await languagesTakenOut(
      handle,
      undefined,
      { removed: taken, text },
      file.after,
      writes,
    )
    const main = await sharedFiles()
    for (const key of Object.keys(writes))
      if (!(key in befores)) befores[key] = sharedText(key, main)
    return { writes, befores, languages: gone, refusals, domains }
  }

  /** Story 1066: this server's files aren't Main's as they are, so nothing is told from them. */
  const heldBack = () => filesHeldBack(config) !== undefined

  /** Whether the site keeps its list of files; when it does, it is brought to the disk first. */
  const reconcile = async ({ asItIs = false } = {}): Promise<boolean> => {
    await recoverPublishes(db, config, boot.nodeId)
    // Whoever only reads is told of an import that isn't whole.
    if (!asItIs) await db.locks.withLock(Locks.Schema, () => wholeFolders(db, config))
    await finishEarlierFiles(db, handsWith(undefined))
    await endPrepared(db, config)
    if ((await new SiteFileRepository(db).currentTree()) === undefined) return false
    await reconcileSiteFiles(
      db,
      { dirs: config, heldBack, copiedNow: () => sharedCopied(), textNow: sharedTextNow },
      { by: boot.nodeId },
    )
    return true
  }

  /** Whether a file is bytes in the workspace, in Main or as it began, so is never written as text. */
  const isBytes = async (workspaceId: number, key: string): Promise<boolean> => {
    if (isPublicFileKey(key)) return true
    if (!key.startsWith('site/')) return false
    const held = (await new WorkspaceFileRepository(db).changes(workspaceId, key)).find(
      (c) => c.path === key,
    )
    return [held?.base, held?.now, sharedText(key, new Map())].some((text) =>
      heldAsBytes(key, text),
    )
  }

  /** Keeps the bytes of Main's own file of the site's code, where it is held by them. */
  const keepMain = async (key: string): Promise<void> => {
    if (heldAsBytes(key, sharedText(key, new Map())))
      await (await publicBytes()).keep(targetOf(key) as string)
  }

  /** Lays what a file is to be over Main's in a workspace, and says what that did. */
  const laidOver = async (
    workspaceId: number,
    key: string,
    main: string | null,
    now: string | null,
  ): Promise<Laid> => {
    const store = new WorkspaceFileRepository(db)
    const known = (await store.changes(workspaceId, key)).find((c) => c.path === key)
    const there = known ? known.now : main
    if (there === now) return now === null ? 'not-there' : 'as-it-is'
    const base = known ? known.base : main
    if (now === base) await store.follow(workspaceId, key, null)
    else await store.rebase(workspaceId, key, base, now)
    return now === null ? 'removed' : there === null ? 'added' : 'replaced'
  }

  /** Main's files taken as a workspace's copy. */
  const takeCopy = async (workspaceId: number, handle: Db): Promise<void> => {
    const behind = heldBack() || compareStates(boot.nodeState, await currentSchemaState(db)) < 0
    // In a transaction the files are read as they are: reconciling writes beside it.
    const kept =
      behind || handle !== db
        ? (await new SiteFileRepository(handle).currentTree()) !== undefined
        : await reconcile()
    if (kept) {
      const listed = await new SiteFileRepository(handle).list()
      for (const path of [...listed.keys()])
        if (isDatabaseFile(path) || isWorkflowKey(path)) listed.delete(path)
      await new WorkspaceFileRepository(handle).snapshotListed(workspaceId, listed)
      return
    }
    await new WorkspaceFileRepository(handle).snapshot(workspaceId, await sharedCopied())
  }

  return {
    dirs: config,
    heldBack,
    sharedFiles,
    shown,
    /** A path as a person names it, back to its key (story 653). */
    keyFor,
    /** Whether the site's code is locked, so no file of code changes here (story 653). */
    codeLocked: () => contentFilesLocked(config),

    /**
     * Story 730: one file changed in a workspace and in its copy on another site, merged from
     * what the two agreed as a merge merges it; undefined where a person settles it.
     */
    merged: mergedWithCopy,

    /** Story 399: every file a workspace copies, as Main has it now, by its key. */
    copiedNow: (handle: Db = db) => sharedCopied(handle),

    /** A file as Main has it now, by its full path: a definition's, or any other's. */
    textNow: sharedTextNow,
    standsAt,

    /** Story 996: whether an open workspace changed the file Main has at a path, wherever it was then. */
    changedElsewhere: (path: string, handle: Db = db) => changedElsewhere(handle, path),

    /** Story 837: whether a file of an area is a link on this site's disk, or below one. */
    throughLink(key: string): boolean {
      const area = areaOf(key)
      if (!area) return false
      let at = area.dir
      for (const part of key.slice(area.prefix.length).split('/')) {
        at = join(at, part)
        if (lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) return true
      }
      return false
    },

    /** Story 837: the site's own code, which it reads as it starts, by its path in the site. */
    startUpCode(): Map<string, string> {
      const out = new Map<string, string>()
      if (!existsSync(config.siteDir)) return out
      const patterns = codePatternsHere(config.siteDir)
      const places = ['crombolo.config.ts', '{routes,jobs,middleware,handlers}/**/*', ...patterns]
      for (const each of places)
        for (const path of new Bun.Glob(each).scanSync(config.siteDir)) {
          if (out.has(path) || isPackageFile(path) || !isSiteCode(path, patterns)) continue
          out.set(path, saidOfCode(join(config.siteDir, path)))
        }
      return out
    },

    /**
     * Story 493: brings the list of the site's files to the disk as it is, so a save made
     * while the site ran is a change of its own before anything reads the list. Nothing
     * until the list has been taken, which start-up decides.
     */
    reconcile,

    /**
     * Takes Main's files as the workspace's copy, as it opens: from the list, once it is
     * kept. A node behind the database has not taken the latest files yet, so its disk is
     * not brought into the list first (story 558). A publish is waited for (story 901). A
     * pause begun since it opened is met by what is written in it next, not half way through.
     */
    async snapshot(workspaceId: number, handle: Db = db): Promise<void> {
      if (handle === db)
        return asServer(() => db.locks.withLock(Locks.Schema, () => takeCopy(workspaceId, db)))
      return takeCopy(workspaceId, handle)
    },

    /**
     * Before a workspace changes its schema: its rows built the first time, and brought to Main's
     * types after, which a publish may have changed since the request began (story 901).
     */
    async ensureBuilt(workspace: WorkspaceScope): Promise<void> {
      await db.locks.withLock(Locks.Schema, async () => {
        if (await new WorkspaceRepository(db).schemaBuilt(workspace.id))
          await this.follow(workspace)
        else await rebuilt(workspace)
      })
    },

    /**
     * Builds the workspace's rows from its files; `deleting` are items about to leave it. On a
     * transaction of the caller's, which can't be tried twice, only what Main made is followed.
     */
    async build(
      workspace: WorkspaceScope,
      handle: Db = db,
      deleting: readonly string[] = [],
    ): Promise<void> {
      if (handle === db) return rebuilt(workspace, undefined, deleting)
      const known = await new WorkspaceFileRepository(handle).hashes(workspace.id)
      await takeMain(handle, workspace.id, (key) => !known.has(key))
      await build(workspace, handle, deleting)
    },

    /** Files written as the workspace's own, and its rows built from them, both or neither. */
    writeFiles: (workspace: WorkspaceScope, files: ReadonlyArray<[string, string | null]>) =>
      rebuilt(workspace, async (tx) => {
        const store = new WorkspaceFileRepository(tx)
        for (const [key, text] of files)
          await keepingFiles(() => store.write(workspace.id, key, text, 'none'))
        return true
      }),

    undone,

    /**
     * Story 558: a workspace follows Main's types. Each definition it has not changed is
     * brought to Main's now, and its rows built again if it has them; one it changed keeps
     * its own until it is updated from Main. Answers whether anything moved. Where Main's
     * would not build with the workspace's changes, no definition moves and the workspace
     * keeps its types as they were. Story 722: its actions follow Main's the same way, and
     * build nothing, so they move whether or not its types can; and so do its routes (story 769).
     */
    async follow(workspace: WorkspaceScope): Promise<boolean> {
      const behind = await behindShared(db, workspace.id)
      if (behind.length === 0) return false
      const move = (modulesOnly: boolean) =>
        db.locks.withLock(Locks.Schema, () =>
          db.transaction(async (tx) => {
            const files = await takeMain(
              tx,
              workspace.id,
              (key) => !modulesOnly || isModuleKey(key),
              { modulesOnly },
            )
            if (files.length === 0) return false
            if (
              files.some((key) => !isModuleKey(key)) &&
              (await new WorkspaceRepository(tx).schemaBuilt(workspace.id))
            )
              await build(workspace, tx)
            return true
          }),
        )
      try {
        return await move(false)
      } catch (error) {
        if (!(error instanceof DefinitionsRefused)) throw error
        logger('Workspaces').warning(
          'The workspace {key} keeps its types: Main’s do not build with its changes',
          { key: workspace.key },
        )
        return behind.some(([key]) => isModuleKey(key)) ? move(true) : false
      }
    },

    /** Carries a file the site reads only as it starts to the merge (story 377). */
    async carry(workspaceId: number, path: string, text: string | null): Promise<boolean> {
      if (!isPlainFilePath(path) || !isSiteCode(path, codePatternsHere(config.siteDir)))
        return false
      const store = new WorkspaceFileRepository(db)
      const key = `site/${path}`
      // Bytes are kept before anything names them, and never named by somebody who hasn't sent them.
      if (heldAsBytes(key, text)) return false
      await keepMain(key)
      await db.locks.withLock(Locks.Schema, async () => {
        const known = (await store.changes(workspaceId, key)).find((c) => c.path === key)
        const base = known ? known.base : sharedText(key, new Map())
        await store.rebase(workspaceId, key, base, text)
      })
      return true
    },

    /** Puts a file of the site's code in the workspace, text or not, or takes it away; undefined where it may hold none there. */
    async carryCode(workspaceId: number, path: string, file: string | null) {
      if (!isPlainFilePath(path) || !isSiteCode(path, codePatternsHere(config.siteDir)))
        return undefined
      const key = `site/${path}`
      const now = file === null ? null : saidOfCode(file)
      if (file !== null && heldAsBytes(key, now)) await (await publicBytes()).keep(file)
      return db.locks.withLock(Locks.Schema, async () => {
        await keepMain(key)
        return laidOver(workspaceId, key, sharedText(key, new Map()), now)
      })
    },

    isBytes,

    /** Where the bytes of files that aren't text are kept (stories 1221, 1259). */
    publicBytes,

    /** Main's public files, by key, but for what git keeps an empty folder with. */
    publicKeys: async (): Promise<string[]> =>
      publicFilesIn(config.publicDir)
        .filter((path) => path.split('/').at(-1) !== FOLDER_KEEPER)
        .map((path) => `${PUBLIC_FILES}${path}`),

    /**
     * Puts a public file in the workspace, or takes one away: what it is laid over is kept from
     * here, so that what stands in Main can be put back however it changes meanwhile.
     */
    async carryPublic(workspaceId: number, path: string, line: string | null): Promise<Laid> {
      const key = `${PUBLIC_FILES}${path}`
      const main = await sharedTextNow(key)
      if (main !== null) await (await publicBytes()).keep(targetOf(key) as string)
      return laidOver(workspaceId, key, main, line)
    },

    /** Runs `work` with the public files that publishing these workspaces writes made ready. */
    async withPublic<T>(
      workspaceIds: readonly number[],
      work: (ready: ReadyPublicFiles) => Promise<T>,
    ): Promise<T> {
      const store = new WorkspaceFileRepository(db)
      const writes: PublicWrite[] = []
      for (const id of workspaceIds)
        for (const { path, now } of await store.changes(id))
          if (isPublicFileKey(path) || path.startsWith('site/'))
            writes.push({ key: path, line: now })
      return withPublicReady(config, publicBytes, writes, work)
    },

    /** The same of these files, each as it is to be. */
    withPublicOf<T>(
      writes: readonly PublicWrite[],
      work: (ready: ReadyPublicFiles) => Promise<T>,
    ): Promise<T> {
      return withPublicReady(config, publicBytes, writes, work)
    },

    /** Story 789: a file as a person is told of it. */
    labelOf: (key: string) => (isSettingsFile(key) ? settingsLabel(key) : shown(key)),

    /** Story 789: which of these writes to Main a workspace's own changes would no longer merge over. */
    async clashing(
      workspaceId: number,
      writes: ReadonlyArray<{ path: string; before: string | null; after: string | null }>,
      handle: Db = db,
    ): Promise<string[]> {
      const by = new Map(writes.map((w) => [w.path, w]))
      const answers = (await new WorkspaceGoLiveRepository(handle).answers(workspaceId)).filter(
        (a) => a.kind === 'file',
      )
      // It leaves the file alone, or was settled for the text this gives it.
      const settled = (path: string, after: string | null) =>
        answers.some(
          (a) => a.key === path && (a.take === 'theirs' || a.theirs === valueHash(after)),
        )
      const placedNow = async () => {
        const { moved, own, close } = await places.placed(handle, workspaceId)
        close()
        return { moved, own }
      }
      const { moved, own } = await placedNow()
      const elsewhere = new Set([...moved.values(), ...own.keys()])
      // A definition gone from its place may be in another: Main is taken as each side has it.
      if (
        writes.some((w) => (w.after === null && definedKindOfKey(w.path)) || elsewhere.has(w.path))
      ) {
        const conflicting = async (side: 'before' | 'after') =>
          over(new Map(writes.map((w) => [w.path, w[side]])), async () => [
            ...(await planOf(workspaceId, handle)).conflicts.map(({ path }) => keyFor(path)),
            // One it moves too goes back where it puts it (story 996).
            ...(side === 'after'
              ? [...(await placedNow()).own].flatMap(([from, to]) =>
                  by.get(from)?.before === null && to.path !== from ? [from] : [],
                )
              : []),
          ])
        const before = new Set(await conflicting('before'))
        const listed = new Map([...moved].map(([was, is]) => [is, was]))
        return [...new Set(await conflicting('after'))].filter(
          (path) =>
            !before.has(path) &&
            !settled(listed.get(path) ?? path, by.get(path)?.after ?? null) &&
            !settled(path, by.get(path)?.after ?? null),
        )
      }
      // One whose text is lost is not published, so nothing written to Main is in its way.
      const held = (await new WorkspaceFileRepository(handle).changes(workspaceId)).filter(
        (c) => by.has(c.path) && !c.lost,
      )
      if (held.length === 0) return []
      const shared = lazyTree(() => sharedDefinitions(handle))
      try {
        const out: string[] = []
        for (const c of held) {
          const write = by.get(c.path) as (typeof writes)[number]
          if (settled(c.path, write.after) || write.after === c.now) continue
          const tree = definedKindOfKey(c.path) ? await shared.get() : undefined
          const merges = (text: string | null) => {
            const now = text === null && c.path === WORKSPACE_LANGUAGES ? c.base : text
            return mergeOf(c.path, c.base, c.now, now, 'merge', tree) !== undefined
          }
          if (!merges(write.after) && merges(write.before)) out.push(c.path)
        }
        return out
      } finally {
        shared.close()
      }
    },

    /** Story 789: whether text written over one just published leaves out what that changed. */
    overlaps(
      path: string,
      base: string | null,
      published: string | null,
      after: string | null,
    ): boolean {
      if (published === after) return false
      const merged = mergeOf(path, base, after, published)
      return merged === undefined || !sameButVersion(path, merged.text, after)
    },

    /** Story 789: of `both`, the files two workspaces change apart, the first's as it publishes it. */
    async betweenFiles(
      firstId: number,
      both: readonly WorkspaceFileChange[],
      handle: Db = db,
      laterId?: number,
    ): Promise<Array<{ path: string; name: string; mine: string | null; theirs: string | null }>> {
      const first = await this.plan(firstId, handle)
      const elsewhere = async (id: number) => {
        const { moved, own: moves, close } = await places.placed(handle, id)
        close()
        return moved.size + moves.size > 0
      }
      // A type either moved is at one path in the first and another in the later (story 996).
      if (laterId !== undefined && ((await elsewhere(firstId)) || (await elsewhere(laterId)))) {
        const alone = new Set((await this.plan(laterId, handle)).conflicts.map((c) => c.path))
        const { conflicts } = await this.plan(laterId, handle, [first])
        return conflicts
          .filter((c) => !alone.has(c.path))
          .map((c) => ({
            path: keyFor(c.path),
            name: this.labelOf(keyFor(c.path)),
            mine: c.mine,
            theirs: c.theirs,
          }))
      }
      const own = await new WorkspaceFileRepository(handle).changes(firstId)
      const shared = lazyTree(() => sharedDefinitions(handle))
      try {
        const out = []
        for (const c of both) {
          const theirs =
            c.path in first.writes
              ? (first.writes[c.path] ?? null)
              : (own.find((o) => o.path === c.path)?.now ?? null)
          const tree = definedKindOfKey(c.path) ? await shared.get() : undefined
          if (theirs !== c.now && !mergeOf(c.path, c.base, c.now, theirs, 'merge', tree))
            out.push({ path: c.path, name: this.labelOf(c.path), mine: c.now, theirs })
        }
        return out
      } finally {
        shared.close()
      }
    },

    /** Each changed file merged with Main's now: what would be written, and what conflicts. */
    async plan(
      workspaceId: number,
      handle: Db = db,
      onTopOf: readonly FileMergePlan[] = [],
    ): Promise<FileMergePlan> {
      if (onTopOf.length === 0) return planOf(workspaceId, handle)
      return { ...(await upon(onTopOf, () => planOf(workspaceId, handle))), onTopOf }
    },

    /**
     * Syncs the merged definitions into Main on `tx`, the merge's transaction,
     * then writes every merged file where it lives, through `undo`, which puts
     * them back when the merge is undone after.
     */
    apply(
      tx: Db,
      plan: FileMergePlan,
      undo: MergeUndo,
      follows: Parameters<typeof applyOf>[3] = {},
    ): ReturnType<typeof applyOf> {
      return upon(plan.onTopOf ?? [], () => applyOf(tx, plan, undo, follows))
    },

    /**
     * Main's changes since the copy brought into the workspace (story 380's
     * "update from Main"): each file Main changed is merged with the
     * workspace's; where the two overlap the workspace keeps its own and the file
     * stays a conflict for its merge to answer. Its rows are built again.
     */
    async updateFromShared(workspace: WorkspaceScope): Promise<{
      updated: string[]
      conflicts: FileConflict[]
    }> {
      let updated: string[] = []
      let conflicts: FileConflict[] = []
      await rebuilt(workspace, async (tx) => {
        await places.settle(tx, workspace.id)
        const store = new WorkspaceFileRepository(tx)
        const theirs = await sharedCopied()
        const all = await store.files(workspace.id)
        for (const { path } of await store.changes(workspace.id)) {
          const text = isPublicFileKey(path) ? await sharedTextNow(path) : null
          if (text !== null) theirs.set(path, text)
        }
        for (const key of all.keys())
          if (isDatabaseFile(key)) {
            const text = await databaseFileText(db, key)
            if (text !== null) theirs.set(key, text)
          }
        const own = new Map([...all].filter(([key]) => !key.startsWith('site/')))
        const bases = new Map<string, string | null>()
        for (const c of await store.changes(workspace.id)) bases.set(c.path, c.base)
        updated = []
        conflicts = []
        const shared = lazyTree(() => sharedDefinitions())
        const { own: moves, toMain, toOwn, close } = await places.placed(tx, workspace.id)
        const arrived = new Set([...moves.values()].map(({ path }) => path))
        try {
          for (const key of new Set([...theirs.keys(), ...own.keys(), ...bases.keys()])) {
            if (key.startsWith('site/') || arrived.has(key)) continue
            const to = moves.get(key)?.path ?? key
            const there = own.get(to) ?? null
            const mine = there === null || moves.size === 0 ? there : toMain(to, there)
            const base = bases.has(key) ? (bases.get(key) ?? null) : mine
            const now = await mainFor({ path: key, base }, theirs.get(key) ?? null, tx)
            if (now === base) continue
            const tree = definedKindOfKey(key) ? await shared.get() : undefined
            const deleted = to !== key && now === null
            const merged = deleted ? undefined : mergeOf(key, base, mine, now, 'update', tree)
            if (!merged) {
              const as = (text: string | null) => text && toOwn(key, text)
              conflicts.push({
                path: shown(to),
                definition: isDefinitionKey(key),
                base: as(base),
                mine: there,
                theirs: as(now),
                against: shownAs(there, as(now)),
              })
              continue
            }
            const text =
              merged.text === null || moves.size === 0
                ? merged.text
                : merged.text === mine
                  ? there
                  : toOwn(key, merged.text)
            await bring(store, workspace.id, { key: to, from: key, main: now }, text)
            if (!sameButVersion(key, base, now)) updated.push(shown(to))
          }
        } finally {
          close()
          shared.close()
        }
        return (
          updated.some((path) => isDefinitionKey(keyFor(path))) &&
          (await new WorkspaceRepository(tx).schemaBuilt(workspace.id))
        )
      })
      return { updated, conflicts }
    },

    /**
     * Story 679: one file the workspace changed, against Main's now: as it began, as the
     * workspace has it, as Main has it, and whether Main changed it since. Undefined for one
     * it has not changed, and for a file carried to the merge, which follows no Main copy.
     */
    fileAgainstMain,

    /** Story 679: the files the workspace changed that Main has changed since, by key. */
    async behindMain(workspaceId: number): Promise<Set<string>> {
      const out = new Set<string>()
      const { changes, moved, own, close } = await places.placed(db, workspaceId)
      close()
      if (changes.length === 0) return out
      const schema = await sharedFiles()
      await readAhead(changes.map((c) => c.path))
      const listed = new Map([...moved].map(([from, to]) => [to, from]))
      const arrived = new Set([...own.values()].map(({ path }) => path))
      for (const c of changes) {
        if (arrived.has(c.path)) continue
        if (c.lost || c.path.startsWith('site/') || !isPlainFilePath(c.path)) continue
        const now = isDatabaseFile(c.path)
          ? await databaseFileText(db, c.path)
          : await mainFor(c, sharedText(c.path, schema))
        const at = own.get(c.path)?.path ?? c.path
        if (!sameButVersion(c.path, c.base, now)) out.add(at).add(listed.get(at) ?? at)
      }
      return out
    },

    /**
     * Story 679: what bringing Main's changes into one file would ask: each block of lines
     * both changed apart, none where it merges as *Update from Main* merges it. `whole` where
     * the lines merge but the file would not be taken so: it is then asked as one.
     */
    async fileClashes(
      workspaceId: number,
      path: string,
    ): Promise<{ clashes: UpdateCard[]; whole: boolean } | undefined> {
      const found = await fileAgainstMain(workspaceId, path)
      if (!found?.behind) return undefined
      if (await mergedForUpdate(found)) return { clashes: [], whole: false }
      const clashes = fileClashes(found.base, found.mine, found.now)
      return clashes.length > 0
        ? { clashes, whole: false }
        : { clashes: fileClashes(found.base, found.mine, found.now, true), whole: true }
    },

    /**
     * Story 679: Main's changes brought into one file the workspace changed, as *Update from
     * Main* merges it; where both changed the same lines, `answers` say which to keep, by
     * clash. Its base moves to Main's now and its rows are built again; where they would not
     * build, nothing changes and `DefinitionsRefused` says why. Answers the clashes still
     * unanswered, writing nothing while any is, or false when Main has not changed it.
     */
    async updateFile(
      workspace: WorkspaceScope,
      path: string,
      answers: Readonly<Record<string, UpdateAnswer>>,
      /** What each was shown with (story 999): one over other lines now is unanswered. */
      against: Readonly<Record<string, unknown>> = {},
    ): Promise<{ unanswered: UpdateCard[]; outdated: boolean } | boolean> {
      await settled(workspace)
      let done: { unanswered: UpdateCard[]; outdated: boolean } | boolean = false
      await rebuilt(workspace, async (tx) => {
        done = false
        const found = await fileAgainstMain(workspace.id, path)
        if (!found?.behind) return false
        let text = (await mergedForUpdate(found))?.text
        if (text === undefined) {
          let whole = false
          let clashes = fileClashes(found.base, found.mine, found.now)
          if (clashes.length === 0) {
            whole = true
            clashes = fileClashes(found.base, found.mine, found.now, true)
          }
          const outdated = (c: UpdateCard) =>
            against[c.id] !== undefined && against[c.id] !== c.against
          const unanswered = clashes.filter((c) => !(c.id in answers) || outdated(c))
          if (unanswered.length > 0) {
            done = { unanswered, outdated: unanswered.some(outdated) }
            return false
          }
          text = fileAnswered(found.base, found.mine, found.now, answers, whole)
        }
        await bring(new WorkspaceFileRepository(tx), workspace.id, found, text)
        done = true
        return (
          isDefinitionKey(found.key) &&
          (await new WorkspaceRepository(tx).schemaBuilt(workspace.id))
        )
      })
      return done
    },

    /**
     * Story 677: a file the workspace changed, made or removed, put back as Main has it
     * now; one Main has not got goes from it. A file it copies takes Main's text; any other
     * (the dictionary, the settings, a site file carried to the merge) is read from Main
     * again once its own is gone. Its rows are built again; where they would not build,
     * nothing changes and `DefinitionsRefused` says why. Answers false for a file it has
     * not changed, and for one `unless` says was changed since it was looked at.
     */
    async putBack(
      workspace: WorkspaceScope,
      path: string,
      unless?: (tx: Db, key: string) => Promise<boolean>,
    ): Promise<boolean> {
      const key = keyFor(path)
      let done = false
      const copied =
        !isDatabaseFile(key) &&
        !isMainOnlyKey(key) &&
        (key.startsWith(WORKSPACE_SCHEMA_PREFIX) ||
          areas.some((a) => a.copied && key.startsWith(a.prefix)))
      await rebuilt(workspace, async (tx) => {
        const held = new WorkspaceFileRepository(tx)
        const lost = await held.isLost(workspace.id, key)
        done = lost || (await held.changes(workspace.id, key)).some((c) => c.path === key)
        if (done && (await unless?.(tx, key))) done = false
        if (!done) return false
        const now = copied ? await sharedTextNow(key) : null
        await held.follow(workspace.id, key, now === null ? null : { text: now })
        // While another type's text is lost too, its rows wait: the last put back builds them.
        if (lost && (await held.losing(workspace.id, isDefinitionKey))) return false
        return isDefinitionKey(key) && (await new WorkspaceRepository(tx).schemaBuilt(workspace.id))
      })
      return done
    },

    /**
     * Story 678: files another workspace changed, written into this one as its own edits,
     * each keeping this workspace's base. Its rows are built where a definition came;
     * where they would not build, nothing changes and `DefinitionsRefused` says why.
     */
    async copyIn(
      workspace: WorkspaceScope,
      files: ReadonlyArray<{ key: string; text: string | null; class: string | null }>,
    ): Promise<void> {
      if (files.length === 0) return
      await rebuilt(workspace, async (tx) => {
        const store = new WorkspaceFileRepository(tx)
        for (const file of files)
          await store.write(workspace.id, file.key, file.text, file.class ?? 'none')
        return files.some((f) => isDefinitionKey(f.key))
      })
    },

    /**
     * Story 923: each definition and component the workspace changed, by key, as an edit starts
     * from it: with Main's changes taken, or Main's own text where the two contradict each other.
     */
    async changedOverMain(workspaceId: number): Promise<Map<string, string | null>> {
      const out = new Map<string, string | null>()
      const shared = lazyTree(() => sharedDefinitions())
      const files = await sharedFiles()
      try {
        for (const c of await new WorkspaceFileRepository(db).changes(workspaceId)) {
          if (!laidOverMain(c.path)) continue
          const main = sharedText(c.path, files)
          const tree = definedKindOfKey(c.path) ? await shared.get() : undefined
          const mine = mergeOf(c.path, c.base, c.now, main, 'update', tree)
          out.set(c.path, mine ? mine.text : main)
        }
        return out
      } finally {
        shared.close()
      }
    },

    /**
     * Story 876: files changed from Main's text (`main`) to `next`, written as the workspace's
     * own edits. One it has not changed starts from Main as it is now; one it has takes Main's
     * changes first, then this one over its own. Nothing is written where any of them is refused.
     * `from` is the text `next` was made from, where that is the workspace's own (story 923).
     */
    async edit(workspace: WorkspaceScope, files: ReadonlyArray<WorkspaceEdit>): Promise<void> {
      const shared = lazyTree(() => sharedDefinitions())
      try {
        await rebuilt(workspace, async (tx) => {
          const store = new WorkspaceFileRepository(tx)
          const own = new Map((await store.changes(workspace.id)).map((c) => [c.path, c]))
          for (const { key, main, next, from = main } of files) {
            const cls = fileClass(key, main, next)
            const held = own.get(key)
            if (held && main === null && next === null) {
              await store.write(workspace.id, key, null, cls)
              continue
            }
            if (!held) {
              await store.follow(workspace.id, key, main === null ? null : { text: main })
              await store.write(workspace.id, key, next, cls)
              continue
            }
            if (from === null && held.now !== null && held.now !== next)
              throw new EditRefused('made', key)
            const kind = definedKindOfKey(key)
            const tree = kind ? await shared.get() : undefined
            const mine = mergeOf(key, held.base, held.now, main, 'update', tree)
            if (!mine) throw new EditRefused('clash', key)
            const text = from === mine.text ? next : editedOver(key, from, mine.text, next, tree)
            if (text === undefined) throw new EditRefused('clash', key)
            await store.rebase(workspace.id, key, main, mine.text)
            const was = (held.class ?? 'none') as ChangeClass
            await store.write(workspace.id, key, text, RANK[was] > RANK[cls] ? was : cls)
          }
          return files.some(({ key }) => isDefinitionKey(key))
        })
      } finally {
        shared.close()
      }
    },

    /**
     * Story 790: the lines of a file two workspaces change differently, taken from `from` into `to`
     * as its own edit, on `tx` and under the schema's lock. False where `from` has not changed it.
     */
    async takeFrom(tx: Db, from: WorkspaceScope, to: WorkspaceScope, key: string) {
      const store = new WorkspaceFileRepository(tx)
      const find = async (id: number) => (await store.changes(id, key)).find((c) => c.path === key)
      const [theirs, own] = [await find(from.id), await find(to.id)]
      if (!theirs || !own) return false
      const text = takingFile(key, own.base, own.now, theirs.now, 'theirs')
      const [mine, other] = [(own.class ?? 'none') as ChangeClass, theirs.class as ChangeClass]
      await store.write(to.id, key, text, other && RANK[other] > RANK[mine] ? other : mine)
      if (isDefinitionKey(key)) await build(to, tx)
      return true
    },

    /** Answers a file's conflict: the workspace's, Main's, or a text written for it. */
    async resolve(
      workspace: WorkspaceScope,
      path: string,
      answer: { side: 'mine' | 'theirs' } | { text: string },
      /** What the conflict was shown with (story 999): another now is refused. */
      against?: string,
    ): Promise<boolean> {
      if ('text' in answer && /^(<{7}|={7}|>{7})/m.test(answer.text)) return false
      const key = (await fileAgainstMain(workspace.id, path))?.key ?? keyFor(path)
      // The bytes of a public file are put in the workspace, never written for it.
      if ('text' in answer && (await isBytes(workspace.id, key))) return false
      await readAhead([key])
      await settled(workspace)
      await rebuilt(workspace, async (tx) => {
        const store = new WorkspaceFileRepository(tx)
        // As it was shown: where the workspace has what Main has elsewhere.
        const found = await fileAgainstMain(workspace.id, key)
        const [held] = await store.changes(workspace.id, key)
        const main = isDatabaseFile(key)
          ? await databaseFileText(tx, key)
          : await mainFor(
              { path: key, base: held?.path === key ? held.base : null },
              sharedText(key, await sharedFiles()),
            )
        const theirs = found ? found.now : main
        const mine = (await store.held(workspace.id, key))?.text ?? null
        const shown = [shownAs(mine, theirs), ...(found ? [shownAs(found.mine, theirs)] : [])]
        if (against !== undefined && !shown.includes(against)) throw new AnswerOutdatedError([path])
        const text = 'text' in answer ? answer.text : answer.side === 'mine' ? mine : theirs
        await bring(store, workspace.id, found ?? { key, from: key, main }, text)
        return isDefinitionKey(key) && (await new WorkspaceRepository(tx).schemaBuilt(workspace.id))
      })
      return true
    },
  }
}

export type WorkspaceSchema = ReturnType<typeof createWorkspaceSchema>

/** A file's change made in a workspace: Main's text now, the text it was made from, and what it becomes. */
export interface WorkspaceEdit {
  key: string
  main: string | null
  next: string | null
  from?: string | null
}

/** Story 876: an edit a workspace does not take: it made that file, or Main changed the same in it. */
export class EditRefused extends Error {
  constructor(
    readonly why: 'made' | 'clash',
    readonly path: string,
  ) {
    super(
      why === 'made' ? `${path} already exists.` : `Main and this workspace both changed ${path}.`,
    )
  }
}

export { FileMergeRefused }

const unfiledNow = (one: UnfiledType | undefined): string | null => (one ? unfiledText(one) : null)

const unfiledSaid = ({ kind, type }: UnfiledType): DefinitionSaid => ({
  what: 'type',
  kind,
  value: type as SchemaContentType,
})

/** The definitions among a merge's writes: `schema/`, and the types' files in `components/`. */
const definitionWrites = (writes: Record<string, string | null>) =>
  Object.entries(writes).filter(([key]) => isDefinitionKey(key))

/** Each reason a sync refused, a problem a line: where it is and what it is. */
function refusalWords(report: Pick<SyncReport, 'problems'> & Partial<SyncReport>): string[] {
  if (report.problems.length > 0)
    return report.problems.map((p) => `${p.file}: ${p.path ? `${p.path}: ` : ''}${p.message}`)
  return report.action ? [report.reason ?? report.action] : []
}
