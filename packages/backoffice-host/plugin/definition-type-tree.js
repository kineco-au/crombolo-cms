/**
 * Story 525: Media types or Data types, a row of Components, or Member types, one of Members
 * (story 633), closed until
 * opened: the site's own by name, their folders on disk after them, then Built in, what
 * ships, which nothing moves into or out of. Its manifest's `of` says which row it is.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { actionButtons } from './dialog-actions.js'
import './item-marks.js'
import {
  BUILT_IN,
  DEFINITION_ROWS,
  definitionRowTree,
  folderChange,
  foldersTo,
  moveTargets,
  newRowItemHref,
  rowItemHref,
} from './type-tree-model.js'
import { listTypes, moveType, sendTypeFolder } from './types-client.js'
import { undoChoices, watchUndo } from './workspace-undo.js'

const url = (path) => new URL(path, document.baseURI).pathname

const RELOADS = [
  'entity-updated',
  'entity-deleted',
  'entity-created',
  'request-reload-children-of-entity',
  'request-reload-structure-for-entity',
]

/** The row's id among the open ones; a folder's is its path, Built in its own word. */
const ROOT = '/'
const SHIPPED = '#built-in'

export default class CromboloDefinitionTypeTreeElement extends UmbLitElement {
  static properties = {
    manifest: { attribute: false },
    _row: { state: true },
    _editable: { state: true },
    _creatable: { state: true },
    _asking: { state: true },
    _problem: { state: true },
  }

  #events
  #reload = () => this.#load()
  #moved = () => {
    this.#openToAddress()
    this.requestUpdate()
  }

  #open = new Set()
  #popovers = []

  constructor() {
    super()
    this.consumeContext(UMB_ACTION_EVENT_CONTEXT, (context) => {
      for (const type of RELOADS) this.#events?.removeEventListener(type, this.#reload)
      this.#events = context
      for (const type of RELOADS) context?.addEventListener(type, this.#reload)
    })
  }

  get #of() {
    return this.manifest?.meta?.of ?? 'data'
  }

  #stopUndo

  connectedCallback() {
    super.connectedCallback()
    this.#stopUndo = watchUndo(this)
    this.#load()
    window.addEventListener('changestate', this.#moved)
    window.addEventListener('popstate', this.#moved)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stopUndo?.()
    window.removeEventListener('changestate', this.#moved)
    window.removeEventListener('popstate', this.#moved)
    for (const type of RELOADS) this.#events?.removeEventListener(type, this.#reload)
  }

  async #load() {
    const { rows, editable, creatable } = await listTypes()
    this._row = definitionRowTree(rows?.[this.#of])
    // A row shown as a page of its own starts open: Member types in Settings, with a live site.
    if (this.manifest?.meta?.open) this.#open.add(ROOT)
    this._editable = editable
    this._creatable = creatable
    this.#openToAddress()
  }

  /** Opens the row down to the type the address names. */
  #openToAddress() {
    if (!this._row) return
    const key = location.pathname.split(`/${DEFINITION_ROWS[this.#of].entity}/edit/`)[1]
    const unique = key?.split('/')[0]
    if (!unique) return
    if (this._row.builtIns.some((item) => item.key === unique)) {
      this.#open.add(ROOT)
      this.#open.add(SHIPPED)
      return
    }
    const walk = (node) => [...node.items, ...node.folders.flatMap(walk)]
    const shown = walk(this._row.tree).find((item) => item.key === unique)
    if (!shown) return
    this.#open.add(ROOT)
    for (const path of foldersTo(shown.folder)) this.#open.add(path)
  }

  async #send(change) {
    this._problem = undefined
    const result = await change()
    if (result.ok === false) this._problem = result.message ?? 'That could not be done.'
    this._asking = undefined
    await this.#load()
  }

  #submit(event) {
    event.preventDefault()
    const name = new FormData(event.target).get('name')?.toString().trim()
    if (!name) return
    const { verb, path } = this._asking
    const { method, body } = folderChange(verb, path, name, this.#of)
    if (verb === 'new') this.#open.add(path || ROOT)
    this.#send(() => sendTypeFolder(method, body))
  }

  #asking() {
    const asking = this._asking
    if (!asking) return nothing
    return html`<form class="ask" @submit=${(event) => this.#submit(event)}>
      <input
        name="name"
        aria-label="Folder name"
        placeholder="Folder name"
        .value=${asking.verb === 'rename' ? asking.path.split('/').pop() : ''}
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
          label: asking.verb === 'rename' ? 'Rename' : 'Add',
          onClick: (event) => event.currentTarget.closest('form')?.requestSubmit(),
        },
      )}
    </form>`
  }

  #toggle(id, open) {
    if (open) this.#open.add(id)
    else this.#open.delete(id)
    this.requestUpdate()
  }

  #id(...parts) {
    return [this.#of, ...parts].join('-').replace(/[^a-z0-9]/gi, '-')
  }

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
    return html`<uui-action-bar slot="actions">
      <uui-button compact label=${`Actions for ${label}`} popovertarget=${id}
        ><uui-symbol-more></uui-symbol-more
      ></uui-button>
    </uui-action-bar>`
  }

  #folderChoices(path) {
    const { noun } = DEFINITION_ROWS[this.#of]
    const made = this._creatable
      ? [
          {
            label: `New ${noun}…`,
            icon: 'icon-add',
            run: () => {
              const to = new URL(
                newRowItemHref(this.#of, path, this.manifest?.meta?.editor),
                document.baseURI,
              )
              window.history.pushState(null, '', `${to.pathname}${to.search}`)
            },
          },
        ]
      : []
    if (!this._editable) return made
    const folder = {
      label: 'New folder…',
      icon: 'icon-folder',
      run: () => {
        this._asking = { verb: 'new', path }
      },
    }
    if (!path) return [...made, folder]
    return [
      ...made,
      folder,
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
        run: () => this.#send(() => sendTypeFolder('DELETE', { kind: this.#of, path })),
      },
    ]
  }

  #itemChoices(item) {
    const undo = undoChoices(this, item.key, (c) => this.#send(c))
    if (!this._editable) return undo
    return [
      ...moveTargets(item, this._row.folders).map((folder) => ({
        label: folder ? `Move to ${folder}` : 'Move to the top',
        icon: 'icon-enter',
        run: () => this.#send(() => moveType(item.alias, folder, this.#of)),
      })),
      ...undo,
    ]
  }

  #item(item, choices = this.#itemChoices(item)) {
    const href = url(rowItemHref(this.#of, item.key, this.manifest?.meta?.editor))
    return html`<uui-menu-item
      label=${item.name}
      href=${href}
      ?active=${location.pathname === href}
    >
      <umb-icon slot="icon" name=${item.icon || DEFINITION_ROWS[this.#of].icon}></umb-icon>
      <span slot="label">${item.name}</span>
      <crombolo-item-marks slot="label" .unique=${item.key}></crombolo-item-marks>
      ${this.#menu(this.#id('item', item.key), item.name, choices)}
    </uui-menu-item>`
  }

  #openable({ id, label, icon, choices, count, children, body }) {
    // The count is read with the name, as it is seen beside it.
    return html`<uui-menu-item
      label=${count === undefined ? label : `${label} ${count}`}
      .hasChildren=${children}
      .showChildren=${children && this.#open.has(id)}
      @show-children=${() => this.#toggle(id, true)}
      @hide-children=${() => this.#toggle(id, false)}
      @click-label=${() => this.#toggle(id, !this.#open.has(id))}
    >
      <umb-icon slot="icon" name=${icon}></umb-icon>
      <span slot="label">${label}</span>
      ${count === undefined ? nothing : html`<span slot="badge" class="count">${count}</span>`}
      ${this.#menu(this.#id('folder', id), label, choices)} ${body}
    </uui-menu-item>`
  }

  #folder(node) {
    return this.#openable({
      id: node.path,
      label: node.name,
      icon: 'icon-folder',
      choices: this.#folderChoices(node.path),
      children: node.folders.length + node.items.length > 0,
      body: this.#contents(node),
    })
  }

  #contents(node) {
    return html`${repeat(
      node.items,
      (item) => item.key,
      (item) => this.#item(item),
    )}${repeat(
      node.folders,
      (folder) => folder.path,
      (folder) => this.#folder(folder),
    )}`
  }

  render() {
    if (!this._row) return nothing
    this.#popovers = []
    const row = DEFINITION_ROWS[this.#of]
    const { tree, builtIns, count } = this._row
    const shipped =
      builtIns.length > 0
        ? this.#openable({
            id: SHIPPED,
            label: BUILT_IN,
            icon: 'icon-folder',
            choices: [],
            children: true,
            body: repeat(
              builtIns,
              (item) => item.key,
              (item) => this.#item(item, []),
            ),
          })
        : nothing
    const root = this.#openable({
      id: ROOT,
      label: row.label,
      icon: row.icon,
      choices: this.#folderChoices(''),
      count,
      children: count + tree.folders.length > 0,
      body: html`${this.#contents(tree)}${shipped}`,
    })
    return html`${this.#asking()}
      ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
      <uui-menu-item-list>${root}</uui-menu-item-list>${this.#popovers}`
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
    .problem {
      margin: var(--uui-size-space-2) var(--uui-size-space-4);
      color: var(--uui-color-danger-standalone);
    }
  `
}

if (!customElements.get('crombolo-definition-type-tree'))
  customElements.define('crombolo-definition-type-tree', CromboloDefinitionTypeTreeElement)
