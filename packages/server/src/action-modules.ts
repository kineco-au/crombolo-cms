/**
 * Story 645: a site's server actions as the back office, the command line and a change show
 * them: each module under `components/actions/` with the actions it exports, the templates
 * and components that use each, and the actions a change adds, changes or removes. A
 * workspace holds its own copy (story 722), read with `actionModulesOf`.
 * docs/writing-components.md, "Server actions in the back office".
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { ACTIONS_DIR, MIDDLEWARE_DIR, ROUTES_DIR } from '@crombolo/common'
import { type EntryDecision, isActionName } from '@crombolo/render'
import { type ActionInterception, interceptionReader } from './action-interceptions.ts'
import { foldersIn } from './definition-folders.ts'

const MODULE = /\.(ts|tsx|js|jsx)$/
const DISPOSE = 'dispose'

/** Whether a path as a change or a workspace names it (`components/actions/…`) is an action module. */
export const isActionPath = (path: string): boolean =>
  path.startsWith(`components/${ACTIONS_DIR}/`) && MODULE.test(path) && !path.endsWith('.d.ts')

/** Whether a path as a change or a workspace names it (`components/routes/…`) is a route module (story 769). */
export const isRoutePath = (path: string): boolean =>
  path.startsWith(`components/${ROUTES_DIR}/`) && MODULE.test(path) && !path.endsWith('.d.ts')

/** Whether a path as a change or a workspace names it (`components/middleware/…`) is a middleware module (story 771). */
export const isMiddlewarePath = (path: string): boolean =>
  path.startsWith(`components/${MIDDLEWARE_DIR}/`) && MODULE.test(path) && !path.endsWith('.d.ts')

/** A module's key, its path under `components/actions/` without its extension: `shop/cart`. */
export const actionModuleKey = (path: string): string =>
  path
    .replace(/^\/+/, '')
    .replace(new RegExp(`^(components/)?${ACTIONS_DIR}/`), '')
    .replace(MODULE, '')

const A_MODULE = {
  [ACTIONS_DIR]: 'an action',
  [ROUTES_DIR]: 'a route',
  [MIDDLEWARE_DIR]: 'a middleware',
}

/** A folder of `components/` whose modules are server code reached by its name or address. */
export type ModuleFolder = keyof typeof A_MODULE

/** What a name no action module or folder can have is told (story 713). */
export const ACTION_NAME_SAID = 'A name may hold only letters, digits, - and _.'

/**
 * Why no module may be written at `path` under `components/actions/`: a name it cannot
 * have, or one taken there, by whatever extension. `but` is the file being renamed.
 */
export function actionPathProblem(
  componentsDir: string,
  path: string,
  but?: string,
  /** The folder of `components/` it is under: a route module is held to the same (story 767). */
  folder: ModuleFolder = ACTIONS_DIR,
): { status: 'InvalidName' | 'AlreadyExists'; detail: string } | undefined {
  const dir = join(componentsDir, folder, posix.dirname(path))
  return actionPathProblemAmong(existsSync(dir) ? readdirSync(dir) : [], path, but, folder)
}

/** `actionPathProblem` against the names already in the module's folder: a workspace's (story 722). */
export function actionPathProblemAmong(
  names: readonly string[],
  path: string,
  but?: string,
  folder: ModuleFolder = ACTIONS_DIR,
): { status: 'InvalidName' | 'AlreadyExists'; detail: string } | undefined {
  if (!path.replace(MODULE, '').split('/').every(isActionName))
    return { status: 'InvalidName', detail: ACTION_NAME_SAID }
  const named = (file: string) => file.replace(MODULE, '').toLowerCase()
  const taken = names.find(
    (file) => MODULE.test(file) && file !== but && named(file) === named(posix.basename(path)),
  )
  return taken
    ? { status: 'AlreadyExists', detail: `There is already ${A_MODULE[folder]} ${taken}.` }
    : undefined
}

/** What a new action module starts as, from the back office and the command line alike. */
export const actionScaffold = (): string => `import { Outcome, ok } from '@crombolo/crombolo/routes'

export function send(formData: FormData) {
  const name = String(formData.get('name') ?? '').trim()
  if (!name) return Outcome.unprocessableContent([{ field: 'name', message: 'Enter a name.' }])
  return ok({ name })
}
`

/** The actions a module's source exports, by name: every value export but `dispose`. */
export function actionNames(source: string): string[] {
  try {
    const { exports } = new Bun.Transpiler({ loader: 'tsx' }).scan(source)
    return exports.filter((name) => name !== DISPOSE).sort()
  } catch {
    return []
  }
}

/** A use of an action in a component: the action, and how the code names it. */
export interface ActionUse {
  module: string
  name: string
  /** As it reads in the code: `cart.add` for a namespace, the local name for one imported by name. */
  shown: string
}

const IMPORT = /\bimport\s+(?!type\b)([\w$*{}\s,]+?)\s+from\s*(['"])((?:(?!\2)[^\n])+)\2/g

/** The source with comments blanked, lines kept, so an import in a comment is not read. */
export const withoutComments = (source: string) =>
  source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (text) => text.replace(/[^\n]/g, ' '))

/**
 * The actions a component's source uses, read from its imports of modules under
 * `components/actions/`. `file` is its path under `components/`. A namespace import counts
 * each `name.export` it reads; a named import each name. Read from the source: an action
 * passed on from elsewhere is not followed.
 */
export function actionUses(source: string, file: string): ActionUse[] {
  const code = withoutComments(source)
  const body = code.replace(IMPORT, (text) => text.replace(/[^\n]/g, ' '))
  const out: ActionUse[] = []
  const seen = new Set<string>()
  const add = (use: ActionUse) => {
    const key = `${use.module}\n${use.name}\n${use.shown}`
    if (!seen.has(key)) {
      seen.add(key)
      out.push(use)
    }
  }
  for (const match of code.matchAll(IMPORT)) {
    const clause = (match[1] as string).trim()
    const spec = match[3] as string
    if (!spec.startsWith('.')) continue
    const target = posix.normalize(posix.join(posix.dirname(file), spec))
    if (!target.startsWith(`${ACTIONS_DIR}/`)) continue
    const module = actionModuleKey(target)
    const namespace = /\*\s*as\s+([\w$]+)/.exec(clause)?.[1]
    if (namespace) {
      const read = new RegExp(`(?<![\\w$.])${namespace.replace('$', '\\$')}\\.([\\w$]+)`, 'g')
      for (const used of body.matchAll(read))
        add({ module, name: used[1] as string, shown: `${namespace}.${used[1]}` })
    }
    const named = /\{([^}]*)\}/.exec(clause)?.[1]
    for (const part of named?.split(',') ?? []) {
      const item = part.trim().replace(/^type\s+/, '')
      if (!item || part.trim().startsWith('type ')) continue
      const [name, local] = item.split(/\s+as\s+/).map((s) => s.trim()) as [string, string?]
      add({ module, name, shown: local ?? name })
    }
    const defaulted = /^([\w$]+)\s*(,|$)/.exec(clause)?.[1]
    if (defaulted) add({ module, name: 'default', shown: defaulted })
  }
  return out
}

/**
 * The action modules a component's source imports, by their path under `components/`
 * (`actions/cart.ts`), whether or not it reads any of their actions. `file` is its path there.
 */
export function actionImports(source: string, file: string): string[] {
  const out = new Set<string>()
  for (const match of withoutComments(source).matchAll(IMPORT)) {
    const spec = match[3] as string
    if (!spec.startsWith('.')) continue
    const target = posix.normalize(posix.join(posix.dirname(file), spec))
    if (target.startsWith(`${ACTIONS_DIR}/`)) out.add(target)
  }
  return [...out]
}

/**
 * Story 723: each component among `files` (by path under `components/`, with its text) that
 * imports one of the action modules `removed` names, with the module it imports.
 */
export function removedActionsInUse(
  files: ReadonlyMap<string, string>,
  removed: readonly string[],
): Array<{ file: string; module: string }> {
  const kept = new Set(
    [...files.keys()].filter((path) => path.startsWith(`${ACTIONS_DIR}/`)).map(actionModuleKey),
  )
  const gone = new Map(
    removed.map((path) => [actionModuleKey(path), path] as const).filter(([key]) => !kept.has(key)),
  )
  const out: Array<{ file: string; module: string }> = []
  for (const [path, source] of files) {
    if (!isModuleFile(path)) continue
    for (const target of actionImports(source, path)) {
      const module = gone.get(actionModuleKey(target))
      if (module) out.push({ file: path, module })
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.module.localeCompare(b.module))
}

function filesIn(root: string, dir = root, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) filesIn(root, path, out)
    else if (MODULE.test(name) && !name.endsWith('.d.ts')) out.push(path)
  }
  return out
}

/** Where an action is used: the component's file, and how the code names it. */
export interface ActionUsedBy {
  /** Its path under `components/`. */
  path: string
  shown: string
}

/** An action as its code says: its id, where it is used and what it has intercepted (story 728). */
export interface ListedAction {
  id: string
  name: string
  usedBy: ActionUsedBy[]
  intercepted: ActionInterception
}

/** A function made by `onApproved` or `onRejected`: it has an id to be tried by, and no address. */
export interface ListedDecision {
  id: string
  name: string
  on: EntryDecision
  intercepted: ActionInterception
}

/** One action module, as the back office and `crombolo components list` show it. */
export interface ActionModule {
  /** Its path under `components/actions/`: `cart.ts`, `shop/cart.ts`. */
  path: string
  /** Its folder there, `''` at the top. */
  folder: string
  name: string
  actions: ListedAction[]
  /** What it gives to run once an entry is decided, which nobody can post to (story 745). */
  decisions: ListedDecision[]
}

/**
 * The site's action modules, read from the files under `components/actions/`, each action
 * with the templates and components that import it and what it has intercepted.
 */
export function actionModules(componentsDir: string): {
  modules: ActionModule[]
  /** Every folder there, empty ones included. */
  folders: string[]
} {
  return {
    modules: actionModulesOf(componentSources(componentsDir)),
    folders: foldersIn(componentsDir, 'actions'),
  }
}

/** The text of every module under `components/`, by its path there. */
export function componentSources(componentsDir: string): Map<string, string> {
  const files = new Map<string, string>()
  for (const file of filesIn(componentsDir)) {
    try {
      files.set(relative(componentsDir, file).split(sep).join('/'), readFileSync(file, 'utf8'))
    } catch {}
  }
  return files
}

/** Whether a path under `components/` is a module the listing reads. */
const isModuleFile = (path: string) => MODULE.test(path) && !path.endsWith('.d.ts')

/**
 * The action modules among `files`, by path under `components/` with their text, as a
 * workspace holds them (story 722) or the site's folder does.
 */
export function actionModulesOf(files: ReadonlyMap<string, string>): ActionModule[] {
  const uses = new Map<string, ActionUsedBy[]>()
  const under = `${ACTIONS_DIR}/`
  const { interceptedIn, decides } = interceptionReader(files)
  for (const [path, source] of files) {
    if (path.startsWith(under) || !isModuleFile(path)) continue
    for (const use of actionUses(source, path)) {
      const id = `${use.module}.${use.name}`
      const list = uses.get(id) ?? []
      if (!list.some((u) => u.path === path && u.shown === use.shown))
        list.push({ path, shown: use.shown })
      uses.set(id, list)
    }
  }
  return [...files]
    .filter(([path]) => path.startsWith(under) && isModuleFile(path))
    .map(([full, source]) => [full.slice(under.length), source] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, source]) => {
      const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
      const key = actionModuleKey(path)
      const exported = actionNames(source).map((name) => ({
        id: `${key}.${name}`,
        name,
        on: decides(`${under}${path}`, name),
        intercepted: interceptedIn(`${under}${path}`, name),
      }))
      return {
        path,
        folder,
        name: path.split('/').pop() as string,
        actions: exported.flatMap(({ id, name, on, intercepted }) =>
          on ? [] : [{ id, name, usedBy: uses.get(id) ?? [], intercepted }],
        ),
        decisions: exported.flatMap(({ on, ...one }) => (on ? [{ ...one, on }] : [])),
      }
    })
}

/** The folders that hold a workspace's action modules, by their path under `actions/`. */
export function actionFoldersOf(modules: readonly { folder: string }[]): string[] {
  const out = new Set<string>()
  for (const { folder } of modules) {
    const parts = folder ? folder.split('/') : []
    for (let n = 1; n <= parts.length; n++) out.add(parts.slice(0, n).join('/'))
  }
  return [...out].sort((a, b) => a.localeCompare(b))
}

/** An action module a change adds, changes or removes, with the actions it holds. */
export interface ChangedActions {
  path: string
  change: 'new' | 'changed' | 'deleted'
  /** Its actions' ids: as it is after the change, or as it was where the change removes it. */
  actions: string[]
}

/**
 * The action modules among a change's or a workspace's files, apart from the rest, since
 * anyone can post to an action: each new, changed or removed module with its actions.
 */
export function changedActions(
  files: ReadonlyArray<{ path: string; before: string | null; after: string | null }>,
): ChangedActions[] {
  return files
    .filter((file) => isActionPath(file.path) && file.before !== file.after)
    .map((file) => {
      const key = actionModuleKey(file.path)
      const source = (file.after ?? file.before) as string
      const { decides } = interceptionReader(new Map([[file.path, source]]))
      const change: ChangedActions['change'] =
        file.before === null ? 'new' : file.after === null ? 'deleted' : 'changed'
      return {
        path: file.path,
        change,
        actions: actionNames(source)
          .filter((name) => !decides(file.path, name))
          .map((name) => `${key}.${name}`),
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}
