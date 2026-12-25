/**
 * The tree of forms (story 289), in Structure: their folders and their items,
 * with making, renaming and moving, or a word saying why they cannot be changed.
 * Forms' root opens the list of forms; a folder is a real folder of files.
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import { definitionTree, readOnlyWords } from './definition-tree-model.js'
import { formsTree, sendFormFolder } from './forms-client.js'
import { askNewForm } from './new-form.js'
import { deleteSiteForm, readSiteForm } from './site-forms-client.js'
import { deletingWords, markedAs, namesOf, siteFormHref } from './site-forms-model.js'
import { CromboloTreeElement, url } from './tree-parts.js'
import { countIn, folderNamed } from './type-tree-model.js'
import { undoChoices } from './workspace-undo.js'

/** Structure, a place under Content (story 385). */
const STRUCTURE = 'section/content/structure'

/** A form's screens, in Components (Structure). */
const formsAt = () => `${STRUCTURE}/forms`

const KINDS = {
  Forms: {
    label: 'Forms',
    get root() {
      return formsAt()
    },
    rootLabel: 'Forms',
    itemNoun: 'form',
    icon: 'icon-notepad',
    open: (item) => siteFormHref(item.path),
    create: askNewForm,
    async load() {
      const { items = [], ...rest } = await formsTree()
      return { ...rest, items: items.map((item) => ({ ...item, name: item.file })) }
    },
    folder: sendFormFolder,
  },
}

export default class CromboloDefinitionTreeElement extends CromboloTreeElement {
  static properties = {
    /** The tree to show; without it, the menu item's, else whichever the address belongs to. */
    kind: { type: String },
    /** Set by the menu, as for any menu item: its `meta.kind` names the tree. */
    manifest: { attribute: false },
    _kind: { state: true },
    _tree: { state: true },
    _because: { state: true },
  }

  /** Its items, by file. */
  #files = []

  get reloads() {
    return ['crombolo:definitions-changed']
  }

  begin() {
    this.moved()
  }

  moved() {
    super.moved()
    const kind = this.kind ?? this.manifest?.meta?.kind ?? 'Forms'
    if (kind === this._kind) return
    this._kind = kind
    this.load()
  }

  willUpdate(changed) {
    if (changed.has('manifest')) this.moved()
  }

  get #config() {
    return KINDS[this._kind]
  }

  async load() {
    const kind = this._kind
    const { items, folders, readOnlyBecause } = await this.#config.load()
    // A menu item names its tree after it is made: a load for the tree it had is dropped.
    if (kind !== this._kind) return
    this._tree = definitionTree(items, folders)
    this.#files = items
    this._because = readOnlyBecause
  }

  /** Everything starts open, so what is kept is what was closed. */
  isOpen(path) {
    return !super.isOpen(path)
  }

  toggle(path, open) {
    super.toggle(path, !open)
  }

  async named(name) {
    const { verb, path } = this._asking
    if (verb === 'rename' && !(await this.#mayRename(path))) return
    const { method, body } = folderNamed(verb, path, name)
    this.send(() => this.#config.folder(method, body))
  }

  /** Asked where forms in the folder are drawn elsewhere: imports of them are not rewritten. */
  async #mayRename(folder) {
    const inside = this.#files.filter((item) => `${item.folder}/`.startsWith(`${folder}/`))
    const read = await Promise.all(inside.map((item) => readSiteForm(item.path)))
    const drawn = namesOf(read.flatMap((form) => form.usedBy ?? []))
    if (drawn.length === 0) return true
    return ask(this, {
      headline: `Rename "${folder.split('/').pop()}"?`,
      content: `Used by ${drawn.join(', ')}.`,
      confirmLabel: 'Rename',
    })
  }

  removeFolder(path) {
    this.send(() => this.#config.folder('DELETE', { path }))
  }

  folderChoices(path) {
    if (this._because) return []
    const { itemNoun, create } = this.#config
    const made = { label: `New ${itemNoun}`, icon: 'icon-add', quick: true }
    return [{ ...made, run: () => create(path) }, ...super.folderChoices(path)]
  }

  async #deleteFile(item) {
    const { usedBy = [] } = await readSiteForm(item.path)
    if (await ask(this, deletingWords(item, usedBy))) this.send(() => deleteSiteForm(item.path))
  }

  /** What an item offers: deleting it, and taking back what a workspace changed. */
  #itemChoices(item) {
    const undo = undoChoices(this, markedAs(item.path), (change) => this.send(change))
    if (this._because) return undo
    return [{ label: 'Delete', icon: 'icon-trash', run: () => this.#deleteFile(item) }, ...undo]
  }

  folderHref(path) {
    return path ? undefined : url(this.#config.root)
  }

  #item(item) {
    const href = url(this.#config.open(item))
    return this.drawRow({
      label: item.name,
      icon: this.#config.icon,
      href,
      active: `${location.pathname}${location.search}` === href,
      unique: markedAs(item.path),
      choices: this.#itemChoices(item),
    })
  }

  drawContents(node) {
    return html`${repeat(
      node.folders,
      (folder) => folder.path,
      (folder) => this.drawFolder(folder),
    )}
    ${repeat(
      node.items,
      (item) => item.alias,
      (item) => this.#item(item),
    )}`
  }

  render() {
    if (!this._tree) return html`<uui-loader></uui-loader>`
    const { label, rootLabel, icon } = this.#config
    const words = readOnlyWords(label, this._because)
    const root = { label: rootLabel, icon, count: countIn(this._tree) }
    return this.drawn(() => this.drawFolder(this._tree, root), {
      below: words ? html`<p class="note" role="status">${words}</p>` : nothing,
    })
  }

  static styles = [
    super.styles,
    css`
      .note {
        margin: 0;
        padding: var(--uui-size-space-2) var(--uui-size-space-4);
        font-size: var(--uui-type-small-size);
        line-height: 1.5;
        color: var(--uui-color-text-alt);
      }
    `,
  ]
}

customElements.define('crombolo-definition-tree', CromboloDefinitionTreeElement)
