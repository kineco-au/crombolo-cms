/**
 * Story 767: `GET <plugin>/api/routes`, the site's route modules and every address it answers,
 * for Components' Routes row and a module's screen. `routes/check` says what a save would be
 * refused for, or asks first; `routes/folders` makes, renames and deletes the folders. The text
 * is read and saved through the components' file API, as an action's is.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { type MIDDLEWARE_DIR, ROUTES_DIR } from '@crombolo/common'
import type { Db } from '@crombolo/data'
import { isActionName } from '@crombolo/render'
import { ACTION_NAME_SAID } from './action-modules.ts'
import { recordEdit } from './adapters/change-recording.ts'
import { newRouteProblems, type RouteTrial } from './adapters/route-file-port.ts'
import {
  createFolder,
  deleteFolder,
  type FolderResult,
  folderPath,
  foldersIn,
  renameFolder,
} from './definition-folders.ts'
import type { DeclaredRoute } from './routes.ts'
import {
  listedRoutes,
  pagesHidden,
  type RouteAsk,
  routeAsks,
  routeModulePaths,
  routeModulesOf,
} from './site-routes.ts'

/** The folders whose modules are read and moved here: a middleware's are as a route's (story 770). */
type Top = typeof ROUTES_DIR | typeof MIDDLEWARE_DIR

/** Main's text of one module, by its path under `routes/` or `middleware/`; undefined for none. */
export function routeModuleText(
  componentsDir: string,
  path: string,
  top: Top = ROUTES_DIR,
): string | undefined {
  const root = resolve(componentsDir, top)
  const file = resolve(root, ...path.split('/'))
  if (!file.startsWith(`${root}${sep}`) || !/\.(ts|tsx|js|jsx)$/.test(file)) return undefined
  if (!existsSync(file) || !statSync(file).isFile()) return undefined
  return readFileSync(file, 'utf8')
}

type Pages = ReadonlyMap<string, { key: string; name: string }>

/** The site's route modules and its addresses, as they are served now. */
export function readRoutes(options: {
  componentsDir: string
  routes: readonly DeclaredRoute[]
  pages: Pages
  nameOf: (extension: string) => string | undefined
  /** `workspace`: routes are changed in Main. */
  readOnlyBecause: 'locked' | 'workspace' | null
}) {
  const addresses = listedRoutes(options.routes, {
    nameOf: options.nameOf,
    hidden: pagesHidden(options.routes, options.pages),
  })
  const editable = options.readOnlyBecause === null
  return {
    modules: routeModulesOf(routeModulePaths(options.componentsDir), addresses),
    folders: foldersIn(options.componentsDir, 'routes'),
    addresses,
    editable,
    readOnlyBecause: options.readOnlyBecause,
    foldersEditable: editable,
  }
}

/** What saving `content` at `path` would be refused for, and what it asks first. */
export async function checkRouteSave(
  body: { path?: unknown; content?: unknown },
  options: {
    tried: (
      changes: ReadonlyMap<string, string | null>,
    ) => Promise<{ routes: readonly DeclaredRoute[]; problems: string[] }>
    /** Every address the site answers now. */
    routes: readonly DeclaredRoute[]
    pages: () => Promise<Pages>
  },
): Promise<{ problems: string[]; asks: RouteAsk[] } | undefined> {
  const { path, content } = body
  if (typeof path !== 'string' || typeof content !== 'string') return undefined
  const inside = path.replace(/^\/+/, '')
  if (
    !/\.(ts|tsx|js|jsx)$/.test(inside) ||
    !inside
      .replace(/\.[jt]sx?$/, '')
      .split('/')
      .every(isActionName)
  )
    return { problems: [ACTION_NAME_SAID], asks: [] }
  const changes = new Map([[`${ROUTES_DIR}/${inside}`, content]])
  const problems = await newRouteProblems(
    { problems: async (of) => (await options.tried(of)).problems },
    changes,
  )
  if (problems.length > 0) return { problems, asks: [] }
  const { routes } = await options.tried(changes)
  const beside = options.routes.filter(({ file }) => !file)
  return {
    problems: [],
    asks: routeAsks(options.routes, [...routes, ...beside], await options.pages()),
  }
}

/** A folder of routes made (`POST`), renamed (`PUT`) or deleted (`DELETE`), as Actions' are. */
export async function changeRouteFolder(
  method: string,
  body: { path?: unknown; from?: unknown; to?: unknown },
  options: { db: Db; componentsDir: string; writable: boolean; by?: string; trial: RouteTrial },
  top: Top = ROUTES_DIR,
): Promise<FolderResult> {
  const { db, by, componentsDir, trial } = options
  const named = method === 'PUT' ? body.to : body.path
  if (
    method !== 'DELETE' &&
    !String(named ?? '')
      .split('/')
      .every(isActionName)
  )
    return { ok: false, status: 'invalid', message: ACTION_NAME_SAID }
  if (method === 'POST') return createFolder(top, body.path, options)
  if (method === 'DELETE') return deleteFolder(top, body.path, options)
  const from = folderPath(body.from)
  const to = folderPath(body.to)
  const moved = routeModulePaths(componentsDir, top)
    .filter((path) => from && path.startsWith(`${from}/`))
    .map((path) => ({
      from: `${top}/${path}`,
      to: `${top}/${to}${path.slice((from as string).length)}`,
      text: readFileSync(join(componentsDir, top, path), 'utf8'),
    }))
  // A module's own imports can break as its folder moves.
  if (options.writable && moved.length > 0) {
    const problems = await newRouteProblems(
      trial,
      new Map(moved.flatMap((one) => [[one.from, null] as const, [one.to, one.text] as const])),
    )
    if (problems.length > 0) return { ok: false, status: 'conflict', message: problems.join('\n') }
  }
  const result = await renameFolder(top, from, to, options)
  if (!result.ok) return result
  for (const one of moved) {
    await recordEdit(db, by, `components/${one.from}`, one.text, null)
    await recordEdit(db, by, `components/${one.to}`, null, one.text)
  }
  if (moved.length > 0) await trial.changed()
  return result
}
