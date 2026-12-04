/**
 * Page types, block types and compositions in Structure (story 500): each kind with
 * its folders and its types. A folder is a real folder beside the site's templates;
 * a type moved takes its files with it. Where nothing can change, nothing is offered.
 */
import { UMB_ACTION_EVENT_CONTEXT } from '@umbraco-cms/backoffice/action'
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { actionButtons } from './dialog-actions.js'
import { folderChange, moveTargets, newTypeHref, typeForest, typeHref } from './type-tree-model.js'
import { listTypes, moveType, sendTypeFolder } from './types-client.js'

const url = (path) => new URL(path, document.baseURI).pathname

const RELOADS = [
  'entity-updated',
  'entity-deleted',
  'request-reload-children-of-entity',
  'request-reload-structure-for-entity',
]

export default class CromboloTypeTreeElement extends UmbLitElement {
  static properties = {
    _forest: { state: true },
    _editable: { state: true },
    _creatable: { state: true },
    _asking: { state: true },
    _problem: { state: true },
  }

  #events
  #reload = () => this.#load()
  #moved = () => this.requestUpdate()

  constructor() {
    super()
    this.consumeContext(UMB_ACTION_EVENT_CONTEXT, (context) => {
      for (const type of RELOADS) this.#events?.removeEventListener(type, this.#reload)
      this.#events = context
      for (const type of RELOADS) context?.addEventListener(type, this.#reload)
    })
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
    window.addEventListener('changestate', this.#moved)
    window.addEventListener('popstate', this.#moved)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#moved)
    window.removeEventListener('popstate', this.#moved)
    for (const type of RELOADS) this.#events?.removeEventListener(type, this.#reload)
  }

  async #load() {
    const { kinds, editable, creatable } = await listTypes()
    this._forest = typeForest(kinds)
    this._editable = editable
    this._creatable = creatable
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
    const { kind, verb, path } = this._asking
    const { method, body } = folderChange(kind, verb, path, name)
    this.#send(() => sendTypeFolder(method, body))
  }

  #asking(kind) {
    const asking = this._asking
    if (asking?.kind !== kind) return nothing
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

  /** Which folders are closed, by kind and path. Everything starts open. */
  #closed = new Set()

  #toggle(id, open) {
    if (open) this.#closed.delete(id)
    else this.#closed.add(id)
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

  #folderChoices(kind, path) {
    if (!this._editable) return []
    return [
      {
        label: 'New folder…',
        icon: 'icon-folder',
        run: () => {
          this._asking = { kind, verb: 'new', path }
        },
      },
      {
        label: 'Rename…',
        icon: 'icon-edit',
        run: () => {
          this._asking = { kind, verb: 'rename', path }
        },
      },
      {
        label: 'Delete',
        icon: 'icon-trash',
        run: () => this.#send(() => sendTypeFolder('DELETE', { kind, path })),
      },
    ]
  }

  #itemChoices(item, folders) {
    if (!this._editable) return []
    return moveTargets(item, folders).map((folder) => ({
      label: folder ? `Move to ${folder}` : 'Move to the top',
      icon: 'icon-enter',
      run: () => this.#send(() => moveType(item.alias, folder)),
    }))
  }

  #id(...parts) {
    return parts.join('-').replace(/[^a-z0-9]/gi, '-')
  }

  #item(kind, item) {
    const href = url(typeHref(item.key))
    return html`<uui-menu-item label=${item.name} href=${href} ?active=${location.pathname === href}>
      <umb-icon slot="icon" name=${item.icon}></umb-icon>
      ${this.#menu(this.#id('type', item.alias), item.name, this.#itemChoices(item, kind.folders))}
    </uui-menu-item>`
  }

  #folder(kind, node) {
    const id = `${kind.kind}:${node.path}`
    const children = node.folders.length + node.items.length > 0
    return html`<uui-menu-item
      label=${node.name}
      .hasChildren=${children}
      .showChildren=${children && !this.#closed.has(id)}
      @show-children=${() => this.#toggle(id, true)}
      @hide-children=${() => this.#toggle(id, false)}
      @click-label=${() => this.#toggle(id, this.#closed.has(id))}
    >
      <umb-icon slot="icon" name="icon-folder"></umb-icon>
      ${this.#menu(this.#id('folder', kind.kind, node.path), node.name, this.#folderChoices(kind.kind, node.path))}
      ${this.#children(kind, node)}
    </uui-menu-item>`
  }

  #children(kind, node) {
    return html`${repeat(
      node.folders,
      (folder) => folder.path,
      (folder) => this.#folder(kind, folder),
    )}${repeat(
      node.items,
      (item) => item.alias,
      (item) => this.#item(kind, item),
    )}`
  }

  #kind(kind) {
    const go = (to) => () => window.history.pushState(null, '', url(to))
    return html`<section data-kind=${kind.kind}>
      <header>
        <h3>${kind.label}</h3>
        ${
          this._creatable && kind.create
            ? html`<uui-button
                compact
                label=${kind.create}
                title=${kind.create}
                @click=${go(newTypeHref(kind.preset))}
                ><umb-icon name="icon-add"></umb-icon
              ></uui-button>`
            : nothing
        }
        ${
          this._editable
            ? html`<uui-button
                compact
                label="+ Folder"
                @click=${() => {
                  this._asking = { kind: kind.kind, verb: 'new', path: '' }
                }}
              ></uui-button>`
            : nothing
        }
      </header>
      ${this.#asking(kind.kind)}
      <uui-menu-item-list>${this.#children(kind, kind.tree)}</uui-menu-item-list>
    </section>`
  }

  render() {
    if (!this._forest) return html`<uui-loader></uui-loader>`
    this.#popovers = []
    const kinds = this._forest.map((kind) => this.#kind(kind))
    return html`${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
      ${kinds}${this.#popovers}`
  }

  static styles = css`
    :host {
      display: block;
    }
    header {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-1);
      padding: var(--uui-size-space-3) var(--uui-size-space-3) 0 var(--uui-size-space-5);
    }
    h3 {
      flex: 1;
      margin: 0;
      font-size: var(--uui-type-small-size);
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--uui-color-text-alt);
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
      margin: 0;
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
      font-size: var(--uui-type-small-size);
      line-height: 1.5;
      color: var(--uui-color-danger);
    }
  `
}

customElements.define('crombolo-type-tree', CromboloTypeTreeElement)
