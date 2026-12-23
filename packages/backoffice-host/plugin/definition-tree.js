/**
 * The tree of forms (story 289), in Structure: their folders and their items,
 * with making, renaming and moving, or a word saying why they cannot be changed.
 * Forms' root opens the list of forms; a folder is a real folder of files.
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import './item-marks.js'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { ask } from './ask.js'
import { definitionTree, readOnlyWords } from './definition-tree-model.js'
import { actionButtons } from './dialog-actions.js'
import { formsTree, moveForm, sendFormFolder } from './forms-client.js'
import { askNewForm } from './new-form.js'
import { deleteSiteForm, readSiteForm } from './site-forms-client.js'
import { deletingWords, markedAs, namesOf, siteFormHref } from './site-forms-model.js'
import { countIn } from './type-tree-model.js'
import { undoChoices, watchUndo } from './workspace-undo.js'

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
    // Story 747: a form that is a component opens in the code editor, by its file.
    open: (item) =>
      item.path ? siteFormHref(item.path) : `${formsAt()}?form=${encodeURIComponent(item.key)}`,
    create: askNewForm,
    async load() {
      const { items, components = [], ...rest } = await formsTree()
      return { ...rest, items: [...items, ...components.map((c) => ({ ...c, name: c.file }))] }
    },
    folder: sendFormFolder,
    move: moveForm,
  },
}

const url = (path) =>
  new URL(path, document.baseURI).pathname + new URL(path, document.baseURI).search

export default class CromboloDefinitionTreeElement extends UmbLitElement {
  static properties = {
    /** The tree to show; without it, the menu item's, else whichever the address belongs to. */
    kind: { type: String },
    /** Set by the menu, as for any menu item: its `meta.kind` names the tree. */
    manifest: { attribute: false },
    _kind: { state: true },
    _tree: { state: true },
    _because: { state: true },
    _asking: { state: true },
    _problem: { state: true },
  }

  /** The items that are components, by file. */
  #files = []

  #follow = () => {
    // The row of what the address opens is marked.
    this.requestUpdate()
    const kind = this.kind ?? this.manifest?.meta?.kind ?? 'Forms'
    if (kind === this._kind) return
    this._kind = kind
    this.#load()
  }

  #reload = () => this.#load()

  willUpdate(changed) {
    if (changed.has('manifest')) this.#follow()
  }

  #stopUndo

  connectedCallback() {
    super.connectedCallback()
    this.#stopUndo = watchUndo(this)
    this.#follow()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    window.addEventListener('crombolo:definitions-changed', this.#reload)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stopUndo?.()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener('crombolo:definitions-changed', this.#reload)
  }

  get #config() {
    return KINDS[this._kind]
  }

  async #load() {
    const kind = this._kind
    const { items, folders, readOnlyBecause } = await this.#config.load()
    // A menu item names its tree after it is made: a load for the tree it had is dropped.
    if (kind !== this._kind) return
    this._tree = definitionTree(items, folders)
    this.#files = items.filter((item) => item.path)
    this._folders = folders
    this._because = readOnlyBecause
  }

  get #editable() {
    return !this._because
  }

  /** A folder change, and what stopped it, if anything did. */
  async #send(change) {
    this._problem = undefined
    const result = await change()
    if (result.ok === false) this._problem = result.message ?? 'That could not be done.'
    this._asking = undefined
    await this.#load()
  }

  async #submit(event) {
    event.preventDefault()
    const name = new FormData(event.target).get('name')?.toString().trim()
    if (!name) return
    const { verb, path } = this._asking
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
    if (verb === 'new') {
      const target = path ? `${path}/${name}` : name
      this.#send(() => this.#config.folder('POST', { path: target }))
    } else {
      const to = parent ? `${parent}/${name}` : name
      const drawn = await this.#drawnFrom(path)
      if (
        drawn.length > 0 &&
        !(await ask(this, {
          headline: `Rename "${path.split('/').pop()}"?`,
          content: `Used by ${drawn.join(', ')}.`,
          confirmLabel: 'Rename',
        }))
      )
        return
      this.#send(() => this.#config.folder('PUT', { from: path, to }))
    }
  }

  #asking() {
    if (!this._asking) return nothing
    return html`<form class="ask" @submit=${(event) => this.#submit(event)}>
      <input
        name="name"
        aria-label="Folder name"
        placeholder="Folder name"
        .value=${this._asking.verb === 'rename' ? this._asking.path.split('/').pop() : ''}
        autofocus
      />
      ${actionButtons(
        {
          kind: 'secondary',
          label: 'Cancel',
          onClick: () => {
            this._asking = undefined
          },
        },
        {
          kind: 'primary',
          label: this._asking.verb === 'rename' ? 'Rename' : 'Add',
          onClick: (event) => event.currentTarget.closest('form')?.requestSubmit(),
        },
      )}
    </form>`
  }

  /** Which folders are open, by path; the root is `''`. Everything starts open. */
  #closed = new Set()

  #toggle(path, open) {
    if (open) this.#closed.delete(path)
    else this.#closed.add(path)
    this.requestUpdate()
  }

  /** The popovers this render made: drawn after the tree, since a closed folder hides its children. */
  #popovers = []

  /**
   * A row's actions, as Umbraco's tree draws them: "…" for a popover of choices, then the
   * first choice as a button of its own when it is marked `quick`, e.g. "+" for a new item.
   */
  #menu(id, label, choices) {
    if (choices.length === 0) return nothing
    const pick = (run) => () => {
      this.renderRoot.querySelector(`#${id}`)?.hidePopover?.()
      run()
    }
    this.#popovers.push(html`<uui-popover-container id=${id} placement="bottom-start">
      <umb-popover-layout>
        ${choices.map(
          (choice) =>
            html`<uui-menu-item label=${choice.label} @click-label=${pick(choice.run)}>
              <umb-icon slot="icon" name=${choice.icon}></umb-icon>
            </uui-menu-item>`,
        )}
      </umb-popover-layout>
    </uui-popover-container>`)
    const [first] = choices
    return html`<uui-action-bar slot="actions">
      <uui-button compact label=${`Actions for ${label}`} popovertarget=${id}
        ><uui-symbol-more></uui-symbol-more
      ></uui-button>
      ${
        first.quick
          ? html`<uui-button compact label=${first.label} title=${first.label} @click=${first.run}
              ><umb-icon name=${first.icon}></umb-icon
            ></uui-button>`
          : nothing
      }
    </uui-action-bar>`
  }

  /** What a folder offers: a new item or folder in it, and, below the root, renaming or deleting it. */
  #folderChoices(path) {
    if (!this.#editable) return []
    return [
      {
        label: `New ${this.#config.itemNoun}`,
        icon: 'icon-add',
        quick: true,
        run: () => this.#config.create(path),
      },
      {
        label: 'New folder…',
        icon: 'icon-folder',
        run: () => {
          this._asking = { verb: 'new', path }
        },
      },
      ...(path
        ? [
            {
              label: 'Rename…',
              icon: 'icon-edit',
              run: () => {
                this._asking = { verb: 'rename', path }
              },
            },
            {
              label: 'Delete',
              icon: 'icon-trash',
              run: () => this.#send(() => this.#config.folder('DELETE', { path })),
            },
          ]
        : []),
    ]
  }

  /** How the workspace's marks name an item. */
  #marked(item) {
    return item.path ? markedAs(item.path) : (item.key ?? `${this.#config.itemNoun}:${item.alias}`)
  }

  /** What draws the forms in a folder, by name: their imports of them are not rewritten. */
  async #drawnFrom(folder) {
    const inside = this.#files.filter((item) => `${item.folder}/`.startsWith(`${folder}/`))
    const read = await Promise.all(inside.map((item) => readSiteForm(item.path)))
    return namesOf(read.flatMap((form) => form.usedBy ?? []))
  }

  async #deleteFile(item) {
    const { usedBy = [] } = await readSiteForm(item.path)
    if (await ask(this, deletingWords(item, usedBy))) this.#send(() => deleteSiteForm(item.path))
  }

  /** What an item offers: moving it to another folder; a component, which others import, deleting. */
  #itemChoices(item) {
    const undo = undoChoices(this, this.#marked(item), (c) => this.#send(c))
    if (this.#editable && item.path)
      return [{ label: 'Delete', icon: 'icon-trash', run: () => this.#deleteFile(item) }, ...undo]
    if (!this.#editable || (this._folders ?? []).length === 0) return undo
    return [
      ...['', ...this._folders]
        .filter((folder) => folder !== (item.folder ?? ''))
        .map((folder) => ({
          label: folder ? `Move to ${folder}` : 'Move to the top',
          icon: 'icon-enter',
          run: () => this.#send(() => this.#config.move(item.alias, folder)),
        })),
      ...undo,
    ]
  }

  #idFor(kind, key) {
    return `${kind}-${key.replace(/[^a-z0-9]/gi, '-')}`
  }

  /** A folder, or with `root`, the tree's own row: its icon and how many it holds (story 532). */
  #folder(node, label, href, root = false) {
    const children = node.folders.length + node.items.length > 0
    return html`<uui-menu-item
      label=${root ? `${label} ${countIn(node)}` : label}
      href=${href ?? nothing}
      .hasChildren=${children}
      .showChildren=${children && !this.#closed.has(node.path)}
      ?active=${href !== undefined && url(this.#config.root) === location.pathname}
      @show-children=${() => this.#toggle(node.path, true)}
      @hide-children=${() => this.#toggle(node.path, false)}
      @click-label=${href ? nothing : () => this.#toggle(node.path, this.#closed.has(node.path))}
    >
      <umb-icon slot="icon" name=${root ? this.#config.icon : 'icon-folder'}></umb-icon>
      <span slot="label">${label}</span>
      ${root ? html`<span slot="badge" class="count">${countIn(node)}</span>` : nothing}
      ${this.#menu(this.#idFor('folder', node.path || 'root'), label, this.#folderChoices(node.path))}
      ${repeat(
        node.folders,
        (folder) => folder.path,
        (folder) => this.#folder(folder, folder.name),
      )}
      ${repeat(
        node.items,
        (item) => item.alias,
        (item) => {
          const href = url(this.#config.open(item))
          return html`<uui-menu-item
            label=${item.name}
            href=${href}
            ?active=${`${location.pathname}${location.search}` === href}
          >
            <umb-icon slot="icon" name=${this.#config.icon}></umb-icon>
            <span slot="label">${item.name}</span>
            <crombolo-item-marks
              slot="label"
              .unique=${this.#marked(item)}
            ></crombolo-item-marks>
            ${this.#menu(this.#idFor('item', item.alias), item.name, this.#itemChoices(item))}
          </uui-menu-item>`
        },
      )}
    </uui-menu-item>`
  }

  render() {
    if (!this._tree) return html`<uui-loader></uui-loader>`
    const words = readOnlyWords(this.#config.label, this._because)
    this.#popovers = []
    const tree = this.#folder(this._tree, this.#config.rootLabel, url(this.#config.root), true)
    return html`${this.#asking()}
      ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
      ${words ? html`<p class="note" role="status">${words}</p>` : nothing}
<uui-menu-item-list>${tree}</uui-menu-item-list>
      ${this.#popovers}`
  }

  static styles = css`
    :host {
      display: block;
    }
    .count {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .ask {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
    }
    .ask input {
      flex: 1 1 100%;
      font: inherit;
    }
    .note,
    .problem {
      margin: 0;
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
      font-size: var(--uui-type-small-size);
      line-height: 1.5;
      color: var(--uui-color-text-alt);
    }
    .problem {
      color: var(--uui-color-danger-standalone);
    }
  `
}

customElements.define('crombolo-definition-tree', CromboloDefinitionTreeElement)
