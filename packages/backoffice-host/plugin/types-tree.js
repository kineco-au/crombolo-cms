/**
 * What the rows of types share (story 813): Content types (`type-tree.js`), and Media, Data and
 * Member types (`definition-type-tree.js`). Types by name, their folders on disk after them, a type
 * moved from one to another, and the rows opened down to the type the address names.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import { html, repeat } from '@umbraco-cms/backoffice/external/lit'
import { CromboloTreeElement, url } from './tree-parts.js'
import { folderChange, foldersTo, moveTargets, typesIn } from './type-tree-model.js'
import { listTypes, moveType, sendTypeFolder } from './types-client.js'
import { undoChoices } from './workspace-undo.js'

/**
 * A row gives `of`, its kind on the server, none for content types; `entity`, as its editor's
 * address names it; `noun`; `listed(answer)`, its `{ tree, folders }` from what the server lists;
 * `make(folder)`; `hrefOf(item)`; and `lookOf(item)`, its `icon` and, where it has one, `kind`.
 */
export class CromboloTypesTreeElement extends CromboloTreeElement {
  static properties = {
    _listed: { state: true },
    _editable: { state: true },
    _creatable: { state: true },
    _foldersMade: { state: true },
  }

  #events
  #reload = () => this.load()

  constructor() {
    super()
    this.consumeContext(UMB_ACTION_EVENT_CONTEXT, (context) => {
      this.#unhear()
      this.#events = context
      for (const type of this.heard) context?.addEventListener(type, this.#reload)
    })
  }

  /** The back office's own events the row is read again after. */
  get heard() {
    return [
      'entity-updated',
      'entity-deleted',
      'request-reload-children-of-entity',
      'request-reload-structure-for-entity',
    ]
  }

  #unhear() {
    for (const type of this.heard) this.#events?.removeEventListener(type, this.#reload)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#unhear()
  }

  async load() {
    const answer = await listTypes()
    this._listed = this.listed(answer)
    const { editable = answer.editable, creatable = answer.creatable } = this.may(answer)
    this._editable = editable
    this._creatable = creatable
    this._foldersMade = answer.foldersMade !== false
    this.openToAddress()
  }

  /** What this row alone says may be changed, where that is not what the rest answers. */
  may(_answer) {
    return {}
  }

  moved() {
    this.openToAddress()
    super.moved()
  }

  /** The key of the type the address opens, if it opens one of these. */
  get openedKey() {
    return location.pathname.split(`/${this.entity}/edit/`)[1]?.split('/')[0]
  }

  openToAddress() {
    const key = this._listed && this.openedKey
    const shown = key && typesIn(this._listed.tree).find((item) => item.key === key)
    if (shown) this.openTo(shown.folder)
  }

  openTo(folder) {
    for (const path of ['', ...foldersTo(folder)]) this.opened.add(path)
  }

  named(name) {
    const { verb, path } = this._asking
    const { method, body } = folderChange(verb, path, name, this.of)
    if (verb === 'new') this.opened.add(path)
    this.send(() => sendTypeFolder(method, body))
  }

  removeFolder(path) {
    this.send(() => sendTypeFolder('DELETE', { kind: this.of ?? 'pages', path }))
  }

  folderChoices(path) {
    const made = this._creatable
      ? [{ label: `New ${this.noun}…`, icon: 'icon-add', run: () => this.make(path) }]
      : []
    if (!this._editable) return made
    const [folder, ...rest] = super.folderChoices(path)
    return [...made, ...(this._foldersMade ? [folder] : []), ...rest]
  }

  /** What else a type offers, between moving it and undoing a change to it. */
  moreChoices(_item) {
    return []
  }

  #itemChoices(item) {
    const undo = undoChoices(this, item.key, (change) => this.send(change))
    if (!this._editable) return undo
    const moves = moveTargets(item, this._listed.folders).map((folder) => ({
      label: folder ? `Move to ${folder}` : 'Move to the top',
      icon: 'icon-enter',
      run: () => this.send(() => moveType(item.alias, folder, this.of)),
    }))
    return [...moves, ...this.moreChoices(item), ...undo]
  }

  drawItems(items, choicesOf = (item) => this.#itemChoices(item)) {
    return repeat(
      items,
      (item) => item.key,
      (item) => {
        const href = url(this.hrefOf(item))
        return this.drawRow({
          ...this.lookOf(item),
          label: item.name,
          href,
          active: location.pathname === href,
          unique: item.key,
          choices: choicesOf(item),
        })
      },
    )
  }

  drawContents(node) {
    return html`${this.drawItems(node.items)}${repeat(
      node.folders,
      (folder) => folder.path,
      (folder) => this.drawFolder(folder),
    )}`
  }
}
