/**
 * Content types in Components (stories 500, 522): one row, closed until opened, holding
 * page types, block types and compositions together by name, each with its kind's icon,
 * and the folders they share. A folder is a real folder beside the site's templates; a
 * type moved takes its files with it. Where nothing can change, nothing is offered.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { actionButtons } from './dialog-actions.js'
import './item-marks.js'
import { askNewContentType } from './type-create.js'
import {
  CHANGEABLE_KINDS,
  contentTypesHref,
  contentTypeTree,
  countIn,
  folderChange,
  folderInHref,
  foldersTo,
  kindOfType,
  moveTargets,
  typeHref,
} from './type-tree-model.js'
import { changeKind, kindChoices, listTypes, moveType, sendTypeFolder } from './types-client.js'
import { undoChoices, watchUndo } from './workspace-undo.js'

const url = (path) => new URL(path, document.baseURI).pathname

const RELOADS = [
  'entity-updated',
  'entity-deleted',
  'request-reload-children-of-entity',
  'request-reload-structure-for-entity',
]

/** The root row's id among the open ones; a folder's is its path. */
const ROOT = '/'

export default class CromboloTypeTreeElement extends UmbLitElement {
  static properties = {
    _types: { state: true },
    _editable: { state: true },
    _creatable: { state: true },
    _asking: { state: true },
    _problem: { state: true },
    _kindChangeable: { state: true },
    _changing: { state: true },
  }

  #events
  #reload = () => this.#load()
  #moved = () => {
    this.#openToAddress()
    this.requestUpdate()
  }

  /** What is open. Nothing is to begin with beyond what the address names. */
  #open = new Set()

  constructor() {
    super()
    this.consumeContext(UMB_ACTION_EVENT_CONTEXT, (context) => {
      for (const type of RELOADS) this.#events?.removeEventListener(type, this.#reload)
      this.#events = context
      for (const type of RELOADS) context?.addEventListener(type, this.#reload)
    })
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
    const { kinds, editable, creatable, kindChangeable } = await listTypes()
    this._types = contentTypeTree(kinds)
    this._editable = editable
    this._creatable = creatable
    this._kindChangeable = kindChangeable
    this.#openToAddress()
  }

  /** Opens the rows down to what the address names: a folder's list, or an open type. */
  #openToAddress() {
    if (!this._types) return
    const listed = folderInHref(location.pathname)
    const open = (folder) => {
      this.#open.add(ROOT)
      for (const path of foldersTo(folder)) this.#open.add(path)
    }
    if (listed !== undefined) {
      open(listed.includes('/') ? listed.slice(0, listed.lastIndexOf('/')) : '')
      return
    }
    const key = location.pathname.split('/document-type/edit/')[1]?.split('/')[0]
    const shown = key && this.#all().find((item) => item.key === key)
    if (shown) open(shown.folder)
  }

  #all() {
    const walk = (node) => [...node.items, ...node.folders.flatMap(walk)]
    return this._types ? walk(this._types.tree) : []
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
    const { method, body } = folderChange(verb, path, name)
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

  /** The popovers this render made, drawn after the tree: a closed folder hides its children. */
  #popovers = []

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

  #newFolder(path) {
    return {
      label: 'New folder…',
      icon: 'icon-folder',
      run: () => {
        this._asking = { verb: 'new', path }
      },
    }
  }

  #rootChoices() {
    return [...this.#newType(''), ...(this._editable ? [this.#newFolder('')] : [])]
  }

  #newType(folder) {
    if (!this._creatable) return []
    return [
      {
        label: 'New content type…',
        icon: 'icon-add',
        run: () => askNewContentType(this, folder),
      },
    ]
  }

  #folderChoices(path) {
    if (!this._editable) return this.#newType(path)
    return [
      ...this.#newType(path),
      this.#newFolder(path),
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
        run: () => this.#send(() => sendTypeFolder('DELETE', { kind: 'pages', path })),
      },
    ]
  }

  #itemChoices(item) {
    if (!this._editable) return undoChoices(this, item.key, (c) => this.#send(c))
    const moves = moveTargets(item, this._types.folders).map((folder) => ({
      label: folder ? `Move to ${folder}` : 'Move to the top',
      icon: 'icon-enter',
      run: () => this.#send(() => moveType(item.alias, folder)),
    }))
    // Story 510: a type kept in a file may become another kind.
    const kinds =
      this._kindChangeable && item.movable && item.kind !== 'formTypes'
        ? CHANGEABLE_KINDS.filter((kind) => kind.kind !== item.kind).map((kind) => ({
            label: `Make ${kind.word === 'Composition' ? 'a composition' : `a ${kind.word.toLowerCase()}`}`,
            icon: kind.icon,
            run: () => this.#askKind(item, kind.kind),
          }))
        : []
    return [...moves, ...kinds, ...undoChoices(this, item.key, (c) => this.#send(c))]
  }

  /** What becoming `to` takes, asked before anything changes. */
  async #askKind(item, to) {
    this._problem = undefined
    const asked = await kindChoices(item.key)
    const choice = asked?.choices.find((c) => c.kind === to)
    if (!choice) {
      this._problem = 'That could not be done.'
      return
    }
    this._changing = {
      item,
      to,
      usedBy: choice.usedBy,
      loses: choice.loses,
      template: to === 'compositions' && asked.template,
    }
  }

  #changeKind(event) {
    event.preventDefault()
    const { item, to, template } = this._changing
    const kept = template ? new FormData(event.target).get('template')?.toString() : undefined
    this._changing = undefined
    this.#send(() => changeKind(item.key, to, kept))
  }

  #changingKind() {
    const changing = this._changing
    if (!changing) return nothing
    const word = kindOfType(changing.to).word.toLowerCase()
    const close = {
      kind: 'secondary',
      label: changing.usedBy.length > 0 ? 'Close' : 'Cancel',
      onClick: () => {
        this._changing = undefined
      },
    }
    if (changing.usedBy.length > 0)
      return html`<div class="ask" role="alert">
        <p>${changing.item.name} can't be a ${word} while it is used:</p>
        <ul>
          ${changing.usedBy.map((use) => html`<li>${use}</li>`)}
        </ul>
        ${actionButtons(close)}
      </div>`
    return html`<form class="ask" @submit=${(event) => this.#changeKind(event)}>
      <p>Make ${changing.item.name} a ${word}?</p>
      ${
        changing.loses.length > 0
          ? html`<p>It loses:</p>
              <ul>
                ${changing.loses.map((setting) => html`<li>${setting}</li>`)}
              </ul>`
          : nothing
      }
      ${
        changing.template
          ? html`<label
                ><input type="radio" name="template" value="keep" checked /> Keep its template
                as shared code</label
              >
              <label><input type="radio" name="template" value="delete" /> Delete its template</label>`
          : nothing
      }
      ${actionButtons(close, {
        kind: 'primary',
        label: 'Change',
        onClick: (event) => event.currentTarget.closest('form')?.requestSubmit(),
      })}
    </form>`
  }

  #id(...parts) {
    return parts.join('-').replace(/[^a-z0-9]/gi, '-')
  }

  #item(item) {
    const href = url(typeHref(item.key))
    return html`<uui-menu-item
      label=${item.name}
      href=${href}
      data-kind=${item.kind}
      ?active=${location.pathname === href}
    >
      <umb-icon slot="icon" name=${kindOfType(item.kind).icon}></umb-icon>
      <span slot="label">${item.name}</span>
      <crombolo-item-marks slot="label" .unique=${item.key}></crombolo-item-marks>
      ${this.#menu(this.#id('type', item.alias), item.name, this.#itemChoices(item))}
    </uui-menu-item>`
  }

  /** A row that holds types: Content types itself, or one of its folders. */
  #row(node, { id, label, icon, choices, count }) {
    const children = node.folders.length + node.items.length > 0
    const href = url(contentTypesHref(node.path))
    return html`<uui-menu-item
      label=${count === undefined ? label : `${label} ${count}`}
      href=${href}
      .hasChildren=${children}
      .showChildren=${children && this.#open.has(id)}
      ?active=${location.pathname === href}
      @show-children=${() => this.#toggle(id, true)}
      @hide-children=${() => this.#toggle(id, false)}
    >
      <umb-icon slot="icon" name=${icon}></umb-icon>
      <span slot="label">${label}</span>
      ${count === undefined ? nothing : html`<span slot="badge" class="count">${count}</span>`}
      ${this.#menu(this.#id('folder', id), label, choices)}
      ${repeat(
        node.items,
        (item) => item.alias,
        (item) => this.#item(item),
      )}${repeat(
        node.folders,
        (folder) => folder.path,
        (folder) =>
          this.#row(folder, {
            id: folder.path,
            label: folder.name,
            icon: 'icon-folder',
            choices: this.#folderChoices(folder.path),
          }),
      )}
    </uui-menu-item>`
  }

  render() {
    if (!this._types) return html`<uui-loader></uui-loader>`
    this.#popovers = []
    const root = this.#row(this._types.tree, {
      id: ROOT,
      label: 'Content types',
      icon: 'icon-item-arrangement',
      choices: this.#rootChoices(),
      count: countIn(this._types.tree),
    })
    return html`${this.#asking()}${this.#changingKind()}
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
    .ask input:not([type='radio']) {
      flex: 1 1 100%;
      font: inherit;
    }
    .ask p,
    .ask ul,
    .ask label {
      flex: 1 1 100%;
      margin: 0;
    }
    .ask ul {
      padding-left: var(--uui-size-space-5);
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

customElements.define('crombolo-type-tree', CromboloTypeTreeElement)
