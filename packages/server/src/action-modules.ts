/**
 * Story 645: a site's server actions as the back office, the command line and a change show
 * them: each module under `components/actions/` with the actions it exports, the templates
 * and components that use each, and the actions a change adds, changes or removes.
 * docs/writing-components.md, "Server actions in the back office".
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { ACTIONS_DIR } from '@crombolo/common'
import { isActionName } from '@crombolo/render'
import { foldersIn } from './definition-folders.ts'

const MODULE = /\.(ts|tsx|js|jsx)$/
const DISPOSE = 'dispose'

/** Whether a path as a change or a workspace names it (`components/actions/…`) is an action module. */
export const isActionPath = (path: string): boolean =>
  path.startsWith(`components/${ACTIONS_DIR}/`) && MODULE.test(path) && !path.endsWith('.d.ts')

/** What a merge says of an action a workspace changed itself, which it leaves out. */
export const actionLeftOutSaid = (path: string): string =>
  `${path} is not merged: actions are changed in Main.`

/** A module's key, its path under `components/actions/` without its extension: `shop/cart`. */
export const actionModuleKey = (path: string): string =>
  path
    .replace(/^\/+/, '')
    .replace(new RegExp(`^(components/)?${ACTIONS_DIR}/`), '')
    .replace(MODULE, '')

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
): { status: 'InvalidName' | 'AlreadyExists'; detail: string } | undefined {
  if (!path.replace(MODULE, '').split('/').every(isActionName))
    return { status: 'InvalidName', detail: ACTION_NAME_SAID }
  const dir = join(componentsDir, ACTIONS_DIR, posix.dirname(path))
  const named = (file: string) => file.replace(MODULE, '').toLowerCase()
  const taken = (existsSync(dir) ? readdirSync(dir) : []).find(
    (file) => MODULE.test(file) && file !== but && named(file) === named(posix.basename(path)),
  )
  return taken
    ? { status: 'AlreadyExists', detail: `There is already an action ${taken}.` }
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

const IMPORT = /\bimport\s+(?!type\b)([\w$*{}\s,]+?)\s+from\s*(['"])([^'"]+)\2/g

/** The source with comments blanked, lines kept, so an import in a comment is not read. */
const withoutComments = (source: string) =>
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

/** One action module, as the back office and `crombolo components list` show it. */
export interface ActionModule {
  /** Its path under `components/actions/`: `cart.ts`, `shop/cart.ts`. */
  path: string
  /** Its folder there, `''` at the top. */
  folder: string
  name: string
  /** Each action it exports, with its id and where it is used. */
  actions: Array<{ id: string; name: string; usedBy: ActionUsedBy[] }>
}

/**
 * The site's action modules, read from the files under `components/actions/`, each action
 * with the templates and components that import it.
 */
export function actionModules(componentsDir: string): {
  modules: ActionModule[]
  /** Every folder there, empty ones included. */
  folders: string[]
} {
  const root = join(componentsDir, ACTIONS_DIR)
  const uses = new Map<string, ActionUsedBy[]>()
  for (const file of filesIn(componentsDir)) {
    const path = relative(componentsDir, file).split(sep).join('/')
    if (path.startsWith(`${ACTIONS_DIR}/`)) continue
    let source: string
    try {
      source = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    for (const use of actionUses(source, path)) {
      const id = `${use.module}.${use.name}`
      const list = uses.get(id) ?? []
      if (!list.some((u) => u.path === path && u.shown === use.shown))
        list.push({ path, shown: use.shown })
      uses.set(id, list)
    }
  }
  const modules = filesIn(root).map((file) => {
    const path = relative(root, file).split(sep).join('/')
    const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
    const key = actionModuleKey(path)
    let source = ''
    try {
      source = readFileSync(file, 'utf8')
    } catch {}
    return {
      path,
      folder,
      name: path.split('/').pop() as string,
      actions: actionNames(source).map((name) => ({
        id: `${key}.${name}`,
        name,
        usedBy: uses.get(`${key}.${name}`) ?? [],
      })),
    }
  })
  return { modules, folders: foldersIn(componentsDir, 'actions') }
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
      const change: ChangedActions['change'] =
        file.before === null ? 'new' : file.after === null ? 'deleted' : 'changed'
      return {
        path: file.path,
        change,
        actions: actionNames((file.after ?? file.before) as string).map((name) => `${key}.${name}`),
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}
