/**
 * Story 645: the site's server actions as the back office shows them: in the components
 * tree, on a module's screen, beside a template, and in a change. Pure.
 */

const CHANGE_WORDS = { new: 'New', changed: 'Changed', deleted: 'Removed' }

/** One row per action a change adds, changes or removes, with its word. */
export const changedActionRows = (actions) =>
  (actions ?? []).flatMap((module) =>
    module.actions.map((id) => ({ id, says: CHANGE_WORDS[module.change] ?? module.change })),
  )

/** A module's key: its path under `actions/` without the extension. */
export const moduleKey = (path) => String(path).replace(/\.(tsx|ts|jsx|js)$/, '')

/** The address of an action module's screen. */
export const actionModuleHref = (path) =>
  `section/content/structure/actions?module=${encodeURIComponent(path)}`

/** The address of a type's template. */
export const templateHref = (typeKey) =>
  `section/content/structure/workspace/document-type/edit/${typeKey}/view/template`

/** The address of a component file in the code editor. */
export const componentHref = (path) =>
  `section/content/code/workspace/partial-view/edit/${encodeURIComponent(`/${path}`.replaceAll('.', '%dot%'))}`

/** Where a use of an action opens: its type's template, or its component. */
export const usedByHref = (use) =>
  use.kind === 'template' && use.typeKey ? templateHref(use.typeKey) : componentHref(use.path)

/** The folders and modules one level under `folder` (`''` the top), folders first. */
export function actionsUnder(list, folder = '') {
  const folders = (list?.folders ?? []).filter(
    (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '') === folder,
  )
  const modules = (list?.modules ?? []).filter((m) => m.folder === folder)
  return [
    ...folders.map((f) => ({ kind: 'folder', path: f, name: f.split('/').pop() })),
    ...modules.map((m) => ({
      kind: 'module',
      path: m.path,
      name: m.name,
      count: m.actions.length,
    })),
  ]
}

/** What is open as the row first shows: the folders down to the module the address opens. */
export function openedFor(pathname, search) {
  if (!/\/structure\/actions\/?$/.test(pathname)) return []
  const parts = (new URLSearchParams(search).get('module') ?? '').split('/').slice(0, -1)
  return ['', ...parts.map((_, n) => parts.slice(0, n + 1).join('/'))]
}

/** "1 action", "3 actions". */
export const actionsCount = (n) => `${n} ${n === 1 ? 'action' : 'actions'}`

const IMPORT = /\bimport\s+(?!type\b)([\w$*{}\s,]+?)\s+from\s*(['"])([^'"]+)\2/g

const withoutComments = (source) =>
  source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (text) => text.replace(/[^\n]/g, ' '))

/** A relative import's target under `components/`, from a file there. */
function resolved(file, spec) {
  const parts = file.split('/').slice(0, -1)
  for (const part of spec.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.' && part !== '') parts.push(part)
  }
  return parts.join('/')
}

/**
 * The actions a template's source uses, read from its imports of `actions/`: each
 * `ns.name` a namespace import reads, each name a named import takes, with the words the
 * code names it by. `file` is its path under `components/`.
 */
export function actionUsesIn(source, file) {
  const code = withoutComments(String(source ?? ''))
  const body = code.replace(IMPORT, (text) => text.replace(/[^\n]/g, ' '))
  const uses = []
  const add = (id, shown) => {
    if (!uses.some((u) => u.id === id && u.shown === shown)) uses.push({ id, shown })
  }
  for (const match of code.matchAll(IMPORT)) {
    const clause = match[1].trim()
    const spec = match[3]
    if (!spec.startsWith('.')) continue
    const target = resolved(file, spec)
    if (!target.startsWith('actions/')) continue
    const key = moduleKey(target.slice('actions/'.length))
    const namespace = /\*\s*as\s+([\w$]+)/.exec(clause)?.[1]
    if (namespace) {
      const read = new RegExp(`(?<![\\w$.])${namespace.replace('$', '\\$')}\\.([\\w$]+)`, 'g')
      for (const used of body.matchAll(read)) add(`${key}.${used[1]}`, `${namespace}.${used[1]}`)
    }
    const named = /\{([^}]*)\}/.exec(clause)?.[1]
    for (const part of named?.split(',') ?? []) {
      const item = part.trim()
      if (!item || item.startsWith('type ')) continue
      const [name, local] = item.split(/\s+as\s+/).map((s) => s.trim())
      add(`${key}.${name}`, local ?? name)
    }
  }
  return uses
}

/** The actions a template's source uses, by id, each once. */
export const actionsUsedIn = (source, file) => [
  ...new Set(actionUsesIn(source, file).map((use) => use.id)),
]

/** The module an action id is in, from the site's list: `cart.add` → `cart.ts`. */
export function moduleOfAction(list, id) {
  const at = id.lastIndexOf('.')
  const key = id.slice(0, at)
  return (list?.modules ?? []).find((m) => moduleKey(m.path) === key)
}

/** Why a module opens read-only, in the screen's words; undefined when it may be saved. */
export const actionsReadOnlyWords = (because) =>
  because === 'workspace'
    ? 'Actions are changed in Main.'
    : because === 'locked'
      ? "Actions are kept with the site's code, which can't be changed on this site."
      : undefined
