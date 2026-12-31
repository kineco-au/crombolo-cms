/**
 * Story 645: `GET <plugin>/api/actions`, the site's action modules for the components tree,
 * an action module's screen and a template's: each module with its actions, the templates
 * and components that use each, and whether they may be changed here. With a workspace's
 * header, the workspace's own copy (story 722). The text itself is read and saved through
 * the components' file API, as a shared component's is; `actions/folders` makes, renames and
 * deletes the folders in Main (story 713).
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { ACTIONS_DIR } from '@crombolo/common'
import { ContentTypeRepository, type Db } from '@crombolo/data'
import { isActionName, templatesIn } from '@crombolo/render'
import {
  ACTION_NAME_SAID,
  type ActionModule,
  type ActionUsedBy,
  actionFoldersOf,
  actionModules,
  actionModulesOf,
} from './action-modules.ts'
import { recordEdit } from './adapters/change-recording.ts'
import {
  createFolder,
  deleteFolder,
  type FolderResult,
  folderPath,
  renameFolder,
  withEmptyFolders,
} from './definition-folders.ts'
import { filesInTheWay } from './scheduled-in-main.ts'

/** Main's text of one action module, by its path under `actions/`; undefined for none. */
export function actionModuleText(componentsDir: string, path: string): string | undefined {
  const root = resolve(componentsDir, ACTIONS_DIR)
  const file = resolve(root, ...path.split('/'))
  if (!file.startsWith(`${root}${sep}`) || !/\.(ts|tsx|js|jsx)$/.test(file)) return undefined
  if (!existsSync(file) || !statSync(file).isFile()) return undefined
  return readFileSync(file, 'utf8')
}

/** A workspace's text of one action module, by its path under `actions/`, from its files under `components/`. */
export function workspaceActionText(
  files: ReadonlyMap<string, string>,
  path: string,
): string | undefined {
  if (!/\.(ts|tsx|js|jsx)$/.test(path)) return undefined
  return files.get(`${ACTIONS_DIR}/${path.replace(/^\/+/, '')}`)
}

/** What a workspace is told of a folder of actions: folders are made in Main, as a template's are. */
/** Story 906: an action answers at its folder's name, so a rename changes where each is called. */
export const FOLDER_HOLDS_ACTIONS = 'This folder has actions in it. Change them in a workspace.'
export const FOLDERS_IN_MAIN = 'Folders are the site’s, and are changed in Main.'

/** Why actions cannot be changed here: the code is locked, or the person lacks Code. */
export type ActionsReadOnly = 'locked' | 'code'

/** A use of an action, named for the person: a template by its type, a component by its file. */
export interface ActionUseShown {
  path: string
  shown: string
  name: string
  kind: 'template' | 'component'
  typeKey?: string
}

/** Names each use of an action: a type's template by the type, by its alias, else the file. */
export function actionUseNamer(
  componentsDir: string,
  types: ReadonlyMap<string, { name: string; key?: string }>,
): (use: ActionUsedBy) => ActionUseShown {
  const byPath = new Map<string, string>()
  for (const [alias, path] of templatesIn(componentsDir, 'type')) byPath.set(`${path}.tsx`, alias)
  return (use) => {
    const type = types.get(byPath.get(use.path) ?? '')
    if (type) return { ...use, name: type.name, kind: 'template', typeKey: type.key }
    const file = use.path.split('/').pop() as string
    return { ...use, name: file.replace(/\.(tsx|ts|jsx|js)$/, ''), kind: 'component' }
  }
}

export async function readActions(options: {
  db: Db
  componentsDir: string
  /** Whether the person may change code here: Code, and the code not locked. */
  readOnlyBecause: ActionsReadOnly | null
  /** A workspace's files under `components/`, by path there: its own modules (story 722). */
  workspaceFiles?: ReadonlyMap<string, string>
}) {
  const { modules, folders } = options.workspaceFiles
    ? workspaceModules(options.workspaceFiles, options.componentsDir)
    : actionModules(options.componentsDir)
  const named = actionUseNamer(
    options.componentsDir,
    new Map((await new ContentTypeRepository(options.db).all()).map((type) => [type.alias, type])),
  )
  return {
    modules: modules.map((module) => ({
      ...module,
      actions: module.actions.map((action) => ({
        ...action,
        usedBy: action.usedBy.map(named),
      })),
    })),
    folders,
    editable: options.readOnlyBecause === null,
    readOnlyBecause: options.readOnlyBecause,
    // Folders are the site's: a workspace's are those its modules are in (story 722).
    foldersEditable: options.readOnlyBecause === null && !options.workspaceFiles,
  }
}

function workspaceModules(
  files: ReadonlyMap<string, string>,
  componentsDir: string,
): {
  modules: ActionModule[]
  folders: string[]
} {
  const modules = actionModulesOf(files)
  return {
    modules,
    folders: withEmptyFolders(actionFoldersOf(modules), componentsDir, 'actions'),
  }
}

/** A folder of actions made (`POST`), renamed (`PUT`) or deleted (`DELETE`), as Forms' are. */
export async function changeActionFolder(
  method: string,
  body: { path?: unknown; from?: unknown; to?: unknown },
  options: { db: Db; componentsDir: string; writable: boolean; by?: string },
): Promise<FolderResult> {
  const named = method === 'PUT' ? body.to : body.path
  if (
    method !== 'DELETE' &&
    !String(named ?? '')
      .split('/')
      .every(isActionName)
  )
    return { ok: false, status: 'invalid', message: ACTION_NAME_SAID }
  if (method === 'POST') return createFolder('actions', body.path, options)
  if (method === 'DELETE') return deleteFolder('actions', body.path, options)
  const from = folderPath(body.from)
  const inside = actionModules(options.componentsDir).modules.filter((module) =>
    module.path.startsWith(`${from}/`),
  )
  await filesInTheWay(
    options.db,
    inside.map(({ path }) => ({
      path: `components/${ACTIONS_DIR}/${path}`,
      before: readFileSync(join(options.componentsDir, ACTIONS_DIR, path), 'utf8'),
      after: null,
    })),
  )
  const result = await renameFolder('actions', from, body.to, options)
  if (!result.ok) return result
  // Each module's actions answer at a new address, so each is recorded as removed and added.
  for (const { path } of inside) {
    const to = `${result.path}${path.slice((from as string).length)}`
    const text = readFileSync(join(options.componentsDir, ACTIONS_DIR, to), 'utf8')
    await recordEdit(options.db, options.by, `components/${ACTIONS_DIR}/${path}`, text, null)
    await recordEdit(options.db, options.by, `components/${ACTIONS_DIR}/${to}`, null, text)
  }
  return result
}
