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

/** Where the Actions row opens: the list of modules. */
export const ACTIONS_HREF = 'section/content/structure/actions'

/** The address of an action module's screen. */
export const actionModuleHref = (path) => `${ACTIONS_HREF}?module=${encodeURIComponent(path)}`

/** The address a new action is written at, in `folder` (`''` the top). */
export const newActionHref = (folder = '') => `${ACTIONS_HREF}?new=${encodeURIComponent(folder)}`

const atActions = (pathname) => /\/structure\/actions\/?$/.test(pathname)

/** What an address under Actions opens: a module, a new one in a folder, or the list. */
export function openedAt(pathname, search) {
  if (!atActions(pathname)) return undefined
  const asked = new URLSearchParams(search)
  if (asked.get('module')) return { kind: 'module', path: asked.get('module') }
  if (asked.has('new')) return { kind: 'new', folder: asked.get('new') }
  return { kind: 'list' }
}

/** A path once `from`, a module or a folder, is `to`; undefined for one it does not hold. */
export const movedPath = (path, from, to) =>
  path === from || path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : undefined

/**
 * Where an open screen goes once `from` is renamed `to`, or deleted with no `to`;
 * undefined when what it shows is untouched.
 *
 * @param {string} pathname
 * @param {string} search
 * @param {{ from: string, to?: string }} change
 */
export function addressAfter(pathname, search, { from, to }) {
  const opened = openedAt(pathname, search)
  const at = opened?.kind === 'module' ? opened.path : opened?.folder
  const moved = at === undefined ? undefined : movedPath(at, from, to ?? '')
  if (moved === undefined) return undefined
  if (to === undefined) return ACTIONS_HREF
  return opened.kind === 'module' ? actionModuleHref(moved) : newActionHref(moved)
}

/**
 * What the row (`folder`, path `''`), a folder or a module offers; nothing where read-only.
 * Folders are made, renamed and deleted only where `folders` (Main, not a workspace).
 */
export function actionChoices(kind, path, editable, folders = true) {
  if (!editable) return []
  const making = [
    { verb: 'new', label: 'New action', icon: 'icon-add', quick: true },
    ...(folders ? [{ verb: 'new-folder', label: 'New folder…', icon: 'icon-folder' }] : []),
  ]
  const own = [
    { verb: 'rename', label: 'Rename…', icon: 'icon-edit' },
    { verb: 'delete', label: 'Delete', icon: 'icon-trash' },
  ]
  return [
    ...(kind === 'folder' ? making : []),
    ...(path && (kind !== 'folder' || folders) ? own : []),
  ]
}

/** A module's file name from what was typed: `.ts`, or the extension it has, unless one is given. */
export function moduleFileName(typed, was = '') {
  const name = typed.trim()
  if (/\.tsx?$/.test(name)) return name
  return `${name}${/\.tsx?$/.exec(was)?.[0] ?? '.ts'}`
}

/** "Used by Cart page, add-button.", for a module or every one in a folder; `''` for none. */
export function usedByWords(list, path) {
  const names = (list?.modules ?? [])
    .filter((module) => module.path === path || module.path.startsWith(`${path}/`))
    .flatMap((module) => module.actions.flatMap((action) => action.usedBy.map((use) => use.name)))
  return names.length > 0 ? `Used by ${[...new Set(names)].join(', ')}.` : ''
}

/** The address of a type's template. */
export const templateHref = (typeKey) =>
  `section/content/structure/workspace/document-type/edit/${typeKey}/view/template`

/** The address of a component file in the code editor. */
export const componentHref = (path) =>
  `section/content/code/workspace/partial-view/edit/${encodeURIComponent(`/${path}`.replaceAll('.', '%dot%'))}`

/** Where a use of an action opens: its type's template, or its component. */
export const usedByHref = (use) =>
  use.kind === 'template' && use.typeKey ? templateHref(use.typeKey) : componentHref(use.path)

/** What uses an action, each file once. */
export const usersOf = (action) => [
  ...new Map((action.usedBy ?? []).map((use) => [use.path, use])).values(),
]

/** Where a file under `components/` opens: an action module's screen, or the code editor. */
export const codeHref = (path) =>
  path.startsWith('actions/')
    ? actionModuleHref(path.slice('actions/'.length))
    : componentHref(path)

/**
 * Story 728: what an action has intercepted off the live site, in order: its own writes when it
 * is wrapped whole, then each operation, with the file it is wrapped in. Empty for nothing.
 * `ours` is said in Crombolo's words, not the code's.
 *
 * @returns {Array<{ says: string, path?: string, ours?: true }>}
 */
export function interceptedOf(action) {
  const { whole, operations = [] } = action.intercepted ?? {}
  return [
    ...(whole ? [{ says: 'Site and cart', ours: true }] : []),
    ...operations.map(({ does, path }) =>
      does === null ? { says: 'An operation', path, ours: true } : { says: does, path },
    ),
  ]
}

/** Whether a module has something intercepted, as the tree marks it. */
export const interceptsAny = (module) =>
  module.actions.some((action) => interceptedOf(action).length > 0)

const RULES = { default: 'Default', own: 'Its own' }

/** An action's rule for where it is intercepted, and its file when its own; none for nothing. */
export const ruleOf = (action) => {
  const { rule, rulePath } = action.intercepted ?? {}
  return rule ? { says: RULES[rule], path: rulePath } : undefined
}

/** Words as they read within a line. */
export const midLine = (words) => `${words.slice(0, 1).toLowerCase()}${words.slice(1)}`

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
      intercepts: interceptsAny(m),
    })),
  ]
}

/** What is open as the row first shows: the folders down to the module the address opens. */
export function openedFor(pathname, search) {
  if (!atActions(pathname)) return []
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

const EXPORTED =
  /\bexport\s+(?:default\b|(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([\w$]+)|\{([^}]*)\})/g

/** The names a module's source exports for the site to call, read from the code as it stands. */
function exportedNames(source) {
  const names = [...withoutComments(String(source ?? '')).matchAll(EXPORTED)].flatMap((match) => {
    if (match[2] === undefined) return [match[1] ?? 'default']
    return match[2]
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item && !item.startsWith('type '))
      .map((item) => item.split(/\s+as\s+/).pop())
  })
  return new Set(names.filter((name) => name !== 'dispose'))
}

/**
 * Story 759: a module's actions as its code is changed: those `saved`, without the ones the
 * change takes out and with the ones it adds, which nothing is known of until it is saved.
 */
export function actionsAsEdited(module, saved, edited) {
  if (!module) return []
  const { actions } = module
  if (edited === undefined || edited === saved) return actions
  const [before, now] = [exportedNames(saved), exportedNames(edited)]
  const kept = actions.filter((action) => now.has(action.name) || !before.has(action.name))
  const added = [...now]
    .filter((name) => !before.has(name) && !actions.some((action) => action.name === name))
    .map((name) => ({ id: `${moduleKey(module.path)}.${name}`, name, usedBy: [], unsaved: true }))
  return [...kept, ...added].sort((a, b) => (a.name < b.name ? -1 : 1))
}

/** The module an action id is in, from the site's list: `cart.add` → `cart.ts`. */
export function moduleOfAction(list, id) {
  const at = id.lastIndexOf('.')
  const key = id.slice(0, at)
  return (list?.modules ?? []).find((m) => moduleKey(m.path) === key)
}

/** Why a module opens read-only, in the screen's words; undefined when it may be saved. */
export const actionsReadOnlyWords = (because) =>
  because === 'locked'
    ? "Actions are kept with the site's code, which can't be changed on this site."
    : undefined
