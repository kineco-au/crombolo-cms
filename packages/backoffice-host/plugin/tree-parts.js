/**
 * What the back office's own trees share (story 813): a row with its children and its menu, which
 * rows are open, the form that asks a name, sending a change and reading the tree again. Each tree
 * says what its rows are, where they are read and what may be done to one.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { actionButtons } from './dialog-actions.js'
import './item-marks.js'
import { watchUndo } from './workspace-undo.js'

/** An address of the back office's, as `location` has it. */
export const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

/**
 * A tree gives `load()`, which reads it; `named(name)`, for what its form asked; and may give
 * `reloads`, the events on `window` it is read again after, and `moved()`, for a new address.
 */
export class CromboloTreeElement extends UmbLitElement {
  static properties = {
    /** What the form asks a name for: its `verb`, `rename` or another, and the `path` it is of. */
    _asking: { state: true },
    _problem: { state: true },
  }

  /** The rows that are open, by id. */
  opened = new Set()
  #popovers = []
  #stopUndo
  #reload = () => this.load()
  #moved = () => this.moved()

  get reloads() {
    return []
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stopUndo = watchUndo(this)
    this.begin()
    for (const event of this.reloads) window.addEventListener(event, this.#reload)
    window.addEventListener('changestate', this.#moved)
    window.addEventListener('popstate', this.#moved)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stopUndo?.()
    for (const event of this.reloads) window.removeEventListener(event, this.#reload)
    window.removeEventListener('changestate', this.#moved)
    window.removeEventListener('popstate', this.#moved)
  }

  begin() {
    this.load()
  }

  /** The row of what the address opens is marked. */
  moved() {
    this.requestUpdate()
  }

  isOpen(id) {
    return this.opened.has(id)
  }

  toggle(id, open) {
    if (open) this.opened.add(id)
    else this.opened.delete(id)
    this.requestUpdate()
  }

  /** Makes a change, says what stopped it, if anything did, and reads the tree again. */
  async send(change) {
    this._problem = undefined
    const result = await change()
    if (result.ok === false) this._problem = result.message ?? 'That could not be done.'
    this._asking = undefined
    await this.load()
  }

  #submit(event) {
    event.preventDefault()
    const name = new FormData(event.target).get('name')?.toString().trim()
    if (name) this.named(name)
  }

  #form() {
    if (!this._asking) return nothing
    const { verb, path, label = 'Folder name' } = this._asking
    return html`<form class="ask" @submit=${(event) => this.#submit(event)}>
      <input
        name="name"
        aria-label=${label}
        placeholder=${label}
        .value=${verb === 'rename' ? path.split('/').pop() : ''}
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
          label: verb === 'rename' ? 'Rename' : 'Add',
          onClick: (event) => event.currentTarget.closest('form')?.requestSubmit(),
        },
      )}
    </form>`
  }

  /** What a folder offers, the top where `path` is ''; `removeFolder(path)` is the tree's. */
  folderChoices(path) {
    const ask = (verb) => () => {
      this._asking = { verb, path }
    }
    const made = { label: 'New folder…', icon: 'icon-folder', run: ask('new') }
    if (!path) return [made]
    return [
      made,
      { label: 'Rename…', icon: 'icon-edit', run: ask('rename') },
      { label: 'Delete', icon: 'icon-trash', run: () => this.removeFolder(path) },
    ]
  }

  /** A row's "…", and its first choice as a button of its own where it is `quick`. */
  #menu(label, choices) {
    if (choices.length === 0) return nothing
    const id = `menu-${this.#popovers.length}`
    const pick = (choice) => () => {
      this.renderRoot.querySelector(`#${id}`)?.hidePopover?.()
      choice.run()
    }
    this.#popovers.push(html`<uui-popover-container id=${id} placement="bottom-start">
      <umb-popover-layout>
        ${choices.map(
          (choice) =>
            html`<uui-menu-item label=${choice.label} @click-label=${pick(choice)}>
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
          ? html`<uui-button compact label=${first.label} title=${first.label} @click=${pick(first)}
              ><umb-icon name=${first.icon}></umb-icon
            ></uui-button>`
          : nothing
      }
    </uui-action-bar>`
  }

  /**
   * One row. With an `id` it opens onto its `rows()`, by its name too where it has no `href`;
   * `unique` is what the workspace's marks know it by, and `mark` is drawn after them. A `count`
   * is read with the name, as it is seen beside it.
   */
  drawRow({ id, label, icon, href, active, kind, count, unique, mark, choices, children, rows }) {
    const open = Boolean(children) && this.isOpen(id)
    const toggle = (to) => (id === undefined ? nothing : () => this.toggle(id, to))
    return html`<uui-menu-item
      label=${count === undefined ? label : `${label} ${count}`}
      href=${href ?? nothing}
      data-kind=${kind ?? nothing}
      ?active=${active}
      .hasChildren=${Boolean(children)}
      .showChildren=${open}
      @show-children=${toggle(true)}
      @hide-children=${toggle(false)}
      @click-label=${href === undefined ? toggle(!this.isOpen(id)) : nothing}
    >
      <umb-icon slot="icon" name=${icon}></umb-icon>
      <span slot="label">${label}</span>
      ${
        unique === undefined
          ? nothing
          : html`<crombolo-item-marks slot="label" .unique=${unique}></crombolo-item-marks>`
      }
      ${mark ?? nothing}
      ${count === undefined ? nothing : html`<span slot="badge" class="count">${count}</span>`}
      ${this.#menu(label, choices)} ${rows ? rows() : nothing}
    </uui-menu-item>`
  }

  /** Where a folder's row, or the top's, goes; without one it only opens and closes. */
  folderHref(_path) {
    return undefined
  }

  /**
   * A folder of a `definitionTree`, holding what `drawContents(node)` draws; `own` is what the
   * top's row has of its own.
   */
  drawFolder(node, own = {}) {
    const href = this.folderHref(node.path)
    return this.drawRow({
      id: node.path,
      label: node.name,
      icon: 'icon-folder',
      href,
      active: location.pathname === href,
      children: node.folders.length + node.items.length > 0,
      choices: this.folderChoices(node.path),
      rows: () => this.drawContents(node),
      ...own,
    })
  }

  /**
   * The tree: its form, a problem, its rows and their menus, which are drawn last since a closed
   * row hides its children.
   */
  drawn(rows, { above = nothing, below = nothing } = {}) {
    this.#popovers = []
    const drawn = rows()
    return html`${this.#form()}${above}
      ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
      ${below}
      <uui-menu-item-list>${drawn}</uui-menu-item-list>${this.#popovers}`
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
    .ask input:not([type='radio']) {
      flex: 1 1 100%;
      font: inherit;
    }
    .problem {
      margin: 0;
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
      font-size: var(--uui-type-small-size);
      line-height: 1.5;
      color: var(--uui-color-danger-standalone);
    }
  `
}
