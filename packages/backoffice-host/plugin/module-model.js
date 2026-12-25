/**
 * A row of Components whose modules are server code, as the Actions (story 713) and Routes
 * (story 767) rows are: the addresses its screens open at, and what its tree shows and offers.
 * Pure.
 */

/** A path once `from`, a module or a folder, is `to`; undefined for one it does not hold. */
export const movedPath = (path, from, to) =>
  path === from || path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : undefined

/** The addresses of a row at `section/content/structure/<segment>`. */
export function moduleRow(segment) {
  const href = `section/content/structure/${segment}`
  const moduleHref = (path) => `${href}?module=${encodeURIComponent(path)}`
  const newHref = (folder = '') => `${href}?new=${encodeURIComponent(folder)}`
  const isHere = (pathname) => new RegExp(`/structure/${segment}/?$`).test(pathname)
  /** What an address opens: a module, a new one in a folder, or the list. */
  const openedAt = (pathname, search) => {
    if (!isHere(pathname)) return undefined
    const asked = new URLSearchParams(search)
    if (asked.get('module')) return { kind: 'module', path: asked.get('module') }
    if (asked.has('new')) return { kind: 'new', folder: asked.get('new') }
    return { kind: 'list' }
  }
  /**
   * Where an open screen goes once `from` is renamed `to`, or deleted with no `to`;
   * undefined when what it shows is untouched.
   *
   * @param {string} pathname
   * @param {string} search
   * @param {{ from: string, to?: string }} change
   */
  const addressAfter = (pathname, search, { from, to }) => {
    const opened = openedAt(pathname, search)
    const at = opened?.kind === 'module' ? opened.path : opened?.folder
    const moved = at === undefined ? undefined : movedPath(at, from, to ?? '')
    if (moved === undefined) return undefined
    if (to === undefined) return href
    return opened.kind === 'module' ? moduleHref(moved) : newHref(moved)
  }
  /** What is open as the row first shows: the folders down to the module the address opens. */
  const openedFor = (pathname, search) => {
    if (!isHere(pathname)) return []
    const parts = (new URLSearchParams(search).get('module') ?? '').split('/').slice(0, -1)
    return ['', ...parts.map((_, n) => parts.slice(0, n + 1).join('/'))]
  }
  return { href, moduleHref, newHref, openedAt, addressAfter, openedFor }
}

/** What the row (`folder`, path `''`), a folder or a module offers, `making` naming a new module. */
export function moduleChoices(making, kind, path, editable, folders = true) {
  if (!editable) return []
  const made = [
    { verb: 'new', label: making, icon: 'icon-add', quick: true },
    ...(folders ? [{ verb: 'new-folder', label: 'New folder…', icon: 'icon-folder' }] : []),
  ]
  const own = [
    { verb: 'rename', label: 'Rename…', icon: 'icon-edit' },
    { verb: 'delete', label: 'Delete', icon: 'icon-trash' },
  ]
  return [
    ...(kind === 'folder' ? made : []),
    ...(path && (kind !== 'folder' || folders) ? own : []),
  ]
}

/** A module's file name from what was typed: `.ts`, or the extension it has, unless one is given. */
export function moduleFileName(typed, was = '') {
  const name = typed.trim()
  if (/\.tsx?$/.test(name)) return name
  return `${name}${/\.tsx?$/.exec(was)?.[0] ?? '.ts'}`
}

/** The path of a new module in `folder` (`''` the top), from the name typed. */
export const newModulePath = (folder, typed) =>
  [folder, moduleFileName(typed)].filter(Boolean).join('/')

/**
 * What an editor with `path`, or a new module in `folder`, open does as the address comes to open
 * `opened`: the path and folder it takes, and whether it starts afresh, as it does not where only
 * a new module's folder was renamed. Undefined for nothing.
 */
export function editorAfter({ path, folder }, opened) {
  if (opened?.kind === 'module')
    return opened.path === path ? undefined : { path: opened.path, fresh: true }
  if (opened?.kind === 'new') return { folder: opened.folder, fresh: folder === undefined }
  return undefined
}

/** The folders and modules one level under `folder` (`''` the top), folders first. */
export function underFolder(list, folder, entryOf) {
  const folders = (list?.folders ?? []).filter(
    (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '') === folder,
  )
  const modules = (list?.modules ?? []).filter((m) => m.folder === folder)
  return [
    ...folders.map((f) => ({ kind: 'folder', path: f, name: f.split('/').pop() })),
    ...modules.map((m) => ({ kind: 'module', path: m.path, name: m.name, ...entryOf(m) })),
  ]
}
