/**
 * The tree of a row of Components whose modules are server code: Actions (story 645), Routes
 * (story 767) and Middleware (story 770). Its modules in their folders, each opening its screen,
 * and the row itself the list of them; made, renamed and deleted here, in a workspace its own copy
 * of them, marked and undone as every tree's items are. A row says what it is in `row`.
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import { moduleFileName, movedPath } from './module-model.js'
import { CromboloTreeElement, url } from './tree-parts.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'
import { undoChoices } from './workspace-undo.js'

/**
 * What makes a tree one row's: `label` and `icon`, and
 * `moduleIcon` where a module's differs; `folder` under `components/`; `changed`, the
 * event told on `window` once something is; `at`, its `moduleRow`; `files`, its `moduleFiles`;
 * `choices(kind, path, editable, folders)`; `under(list, folder)`; `usedBy(list, path)`, said
 * before a rename or a delete; `leaving(path)`, said before a delete instead where a row has it; and `mark(entry)`, drawn at a module's end.
 */
export class CromboloModuleTreeElement extends CromboloTreeElement {
  static properties = {
    manifest: { attribute: false },
    _list: { state: true },
  }

  /** How the workspace's marks name a module or folder: by its path in the components' files. */
  #markedAs = (path) => (path ? `/${this.row.folder}/${path}` : `/${this.row.folder}`)

  constructor() {
    super()
    this.#openToAddress()
  }

  get reloads() {
    return ['crombolo:definitions-changed', this.row.changed, WORKSPACE_CHOSEN]
  }

  async load() {
    const list = await this.row.files.list()
    if (list.ok) this._list = list
  }

  #openToAddress() {
    for (const path of this.row.at.openedFor(location.pathname, location.search))
      this.opened.add(path)
  }

  moved() {
    this.#openToAddress()
    super.moved()
  }

  /** A change, then what it changed: the tree, and the screen open on it. */
  async send(change, moved) {
    this._problem = undefined
    this._asking = undefined
    const result = await change()
    if (!result.ok) {
      this._problem = result.message
      return
    }
    if (moved?.to) {
      this.opened = new Set([...this.opened].map((p) => movedPath(p, moved.from, moved.to) ?? p))
      this.requestUpdate()
    }
    window.dispatchEvent(new CustomEvent(this.row.changed, { detail: moved }))
    const next = moved && this.row.at.addressAfter(location.pathname, location.search, moved)
    if (next) window.history.replaceState(null, '', url(next))
  }

  async named(typed) {
    const { verb, kind, path } = this._asking
    if (verb === 'new-folder') {
      const made = path ? `${path}/${typed}` : typed
      await this.send(() => this.row.files.sendFolder('POST', { path: made }))
      if (!this._problem) this.toggle(path, true)
      return
    }
    const was = path.split('/').pop()
    const name = kind === 'module' ? moduleFileName(typed, was) : typed
    if (name === was) {
      this._asking = undefined
      return
    }
    const used = this.row.usedBy(this._list, path)
    if (
      used &&
      !(await ask(this, { headline: `Rename "${was}"?`, content: used, confirmLabel: 'Rename' }))
    )
      return
    const to = `${path.slice(0, path.length - was.length)}${name}`
    await this.send(
      () =>
        kind === 'module'
          ? this.row.files.rename(path, name)
          : this.row.files.sendFolder('PUT', { from: path, to }),
      { from: path, to },
    )
  }

  async #delete(kind, path) {
    const sure = await ask(this, {
      headline: `Delete "${path.split('/').pop()}"?`,
      content: (await this.row.leaving?.(path)) ?? this.row.usedBy(this._list, path),
      confirmLabel: 'Delete',
    })
    if (!sure) return
    await this.send(
      () =>
        kind === 'module'
          ? this.row.files.remove(path)
          : this.row.files.sendFolder('DELETE', { path }),
      { from: path },
    )
  }

  #run(verb, kind, path) {
    if (verb === 'new') window.history.pushState(null, '', url(this.row.at.newHref(path)))
    else if (verb === 'delete') this.#delete(kind, path)
    else this._asking = { verb, kind, path, label: kind === 'module' ? 'Name' : undefined }
  }

  /** What a row offers: a row that makes a module has it first, as a "+", as the Forms tree's do. */
  #choices(kind, path) {
    const { editable, foldersEditable } = this._list
    const undo =
      kind === 'module'
        ? undoChoices(this, this.#markedAs(path), (change) => this.send(change))
        : []
    return [
      ...this.row
        .choices(kind, path, editable, foldersEditable !== false)
        .map((choice) => ({ ...choice, run: () => this.#run(choice.verb, kind, path) })),
      ...undo,
    ]
  }

  #folder(path, own) {
    return this.drawRow({
      id: path,
      icon: 'icon-folder',
      unique: this.#markedAs(path),
      children: this.row.under(this._list, path).length > 0,
      choices: this.#choices('folder', path),
      rows: () => (this.isOpen(path) ? this.#entries(path) : nothing),
      ...own,
    })
  }

  #module(entry) {
    const href = url(this.row.at.moduleHref(entry.path))
    return this.drawRow({
      label: entry.name,
      icon: this.row.moduleIcon ?? this.row.icon,
      href,
      active: `${location.pathname}${location.search}` === href,
      unique: this.#markedAs(entry.path),
      mark: this.row.mark?.(entry),
      choices: this.#choices('module', entry.path),
    })
  }

  #entries(folder) {
    return repeat(
      this.row.under(this._list, folder),
      (entry) => `${entry.kind}:${entry.path}`,
      (entry) =>
        entry.kind === 'folder'
          ? this.#folder(entry.path, { label: entry.name })
          : this.#module(entry),
    )
  }

  render() {
    if (!this._list) return html`<uui-loader></uui-loader>`
    const { label, icon, at } = this.row
    const opened = at.openedAt(location.pathname, location.search)?.kind
    return this.drawn(() =>
      this.#folder('', {
        label,
        icon,
        href: url(at.href),
        active: opened === 'list' || opened === 'new',
        count: this._list.modules.length,
      }),
    )
  }

  static styles = [
    super.styles,
    css`
      .mark {
        flex: none;
        margin-left: auto;
        width: 16px;
        height: 16px;
        fill: none;
        stroke: var(--uui-color-text-alt);
        stroke-width: 2;
        stroke-linecap: round;
      }
      crombolo-item-marks:not([hidden]) + .mark {
        margin-left: var(--uui-size-space-2);
      }
    `,
  ]
}
