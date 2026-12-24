/**
 * The tree of a row of Components whose modules are server code: Actions (story 645), Routes
 * (story 767) and Middleware (story 770). Its modules in their folders, each opening its screen,
 * and the row itself the list of them; made, renamed and deleted here, in a workspace its own copy
 * of them, marked and undone as every tree's items are. A row says what it is in `row`.
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { ask } from './ask.js'
import { actionButtons } from './dialog-actions.js'
import './item-marks.js'
import { moduleFileName, movedPath } from './module-model.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'
import { undoChoices, watchUndo } from './workspace-undo.js'

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

/**
 * What makes a tree one row's: `label` and `icon`, and
 * `moduleIcon` where a module's differs; `folder` under `components/`; `changed`, the
 * event told on `window` once something is; `at`, its `moduleRow`; `files`, its `moduleFiles`;
 * `choices(kind, path, editable, folders)`; `under(list, folder)`; `usedBy(list, path)`, said
 * before a rename or a delete; `leaving(path)`, said before a delete instead where a row has it; and `mark(entry)`, drawn at a module's end.
 */
export class CromboloModuleTreeElement extends UmbLitElement {
  static properties = {
    manifest: { attribute: false },
    _list: { state: true },
    _open: { state: true },
    _asking: { state: true },
    _problem: { state: true },
  }

  #reloads = ['crombolo:definitions-changed', this.row.changed, WORKSPACE_CHOSEN]

  /** How the workspace's marks name a module or folder: by its path in the components' files. */
  #markedAs = (path) => (path ? `/${this.row.folder}/${path}` : `/${this.row.folder}`)

  constructor() {
    super()
    this._open = new Set(this.row.at.openedFor(location.pathname, location.search))
  }

  #load = async () => {
    const list = await this.row.files.list()
    if (list.ok) this._list = list
  }

  #follow = () => {
    this._open = new Set([
      ...this._open,
      ...this.row.at.openedFor(location.pathname, location.search),
    ])
  }

  #stopUndo

  connectedCallback() {
    super.connectedCallback()
    this.#stopUndo = watchUndo(this)
    this.#load()
    for (const event of this.#reloads) window.addEventListener(event, this.#load)
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stopUndo?.()
    for (const event of this.#reloads) window.removeEventListener(event, this.#load)
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  #toggle(path, open) {
    const next = new Set(this._open)
    if (open) next.add(path)
    else next.delete(path)
    this._open = next
  }

  /** A change, then what it changed: the tree, and the screen open on it. */
  async #send(change, moved) {
    this._problem = undefined
    this._asking = undefined
    const result = await change()
    if (!result.ok) {
      this._problem = result.message
      return
    }
    if (moved?.to)
      this._open = new Set([...this._open].map((p) => movedPath(p, moved.from, moved.to) ?? p))
    window.dispatchEvent(new CustomEvent(this.row.changed, { detail: moved }))
    const next = moved && this.row.at.addressAfter(location.pathname, location.search, moved)
    if (next) window.history.replaceState(null, '', url(next))
  }

  async #submit(event) {
    event.preventDefault()
    const typed = new FormData(event.target).get('name')?.toString().trim()
    if (!typed) return
    const { verb, kind, path } = this._asking
    if (verb === 'new-folder') {
      const made = path ? `${path}/${typed}` : typed
      await this.#send(() => this.row.files.sendFolder('POST', { path: made }))
      if (!this._problem) this.#toggle(path, true)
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
    await this.#send(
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
    await this.#send(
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
    else this._asking = { verb, kind, path }
  }

  #form() {
    if (!this._asking) return nothing
    const { verb, kind, path } = this._asking
    const label = kind === 'module' ? 'Name' : 'Folder name'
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

  /** The popovers this render made: drawn after the tree, since a closed folder hides its children. */
  #popovers = []

  /** A row's "…" and, for a row that makes one, "+", as the Forms tree draws them. */
  #menu(kind, path, label) {
    const choices = [
      ...this.row.choices(kind, path, this._list.editable, this._list.foldersEditable !== false),
      ...(kind === 'module'
        ? undoChoices(this, this.#markedAs(path), (change) => this.#send(change))
        : []),
    ]
    if (choices.length === 0) return nothing
    const id = `menu-${this.#popovers.length}`
    const run = (choice) => () => {
      this.renderRoot.querySelector(`#${id}`)?.hidePopover?.()
      if (choice.run) choice.run()
      else this.#run(choice.verb, kind, path)
    }
    this.#popovers.push(html`<uui-popover-container id=${id} placement="bottom-start">
      <umb-popover-layout>
        ${choices.map(
          (choice) =>
            html`<uui-menu-item label=${choice.label} @click-label=${run(choice)}>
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
          ? html`<uui-button compact label=${first.label} title=${first.label} @click=${run(first)}
              ><umb-icon name=${first.icon}></umb-icon
            ></uui-button>`
          : nothing
      }
    </uui-action-bar>`
  }

  #entries(folder) {
    return repeat(
      this.row.under(this._list, folder),
      (entry) => `${entry.kind}:${entry.path}`,
      (entry) => {
        if (entry.kind === 'folder') {
          const open = this._open.has(entry.path)
          return html`<uui-menu-item
            label=${entry.name}
            .hasChildren=${this.row.under(this._list, entry.path).length > 0}
            .showChildren=${open}
            @show-children=${() => this.#toggle(entry.path, true)}
            @hide-children=${() => this.#toggle(entry.path, false)}
            @click-label=${() => this.#toggle(entry.path, !open)}
          >
            <umb-icon slot="icon" name="icon-folder"></umb-icon>
            <span slot="label">${entry.name}</span>
            <crombolo-item-marks slot="label" .unique=${this.#markedAs(entry.path)}></crombolo-item-marks>
            ${this.#menu('folder', entry.path, entry.name)}
            ${open ? this.#entries(entry.path) : nothing}
          </uui-menu-item>`
        }
        const href = url(this.row.at.moduleHref(entry.path))
        return html`<uui-menu-item
          label=${entry.name}
          href=${href}
          ?active=${`${location.pathname}${location.search}` === href}
        >
          <umb-icon slot="icon" name=${this.row.moduleIcon ?? this.row.icon}></umb-icon>
          <span slot="label">${entry.name}</span>
          <crombolo-item-marks slot="label" .unique=${this.#markedAs(entry.path)}></crombolo-item-marks>
          ${this.row.mark?.(entry) ?? nothing}
          ${this.#menu('module', entry.path, entry.name)}
        </uui-menu-item>`
      },
    )
  }

  render() {
    if (!this._list) return html`<uui-loader></uui-loader>`
    this.#popovers = []
    const count = this._list.modules.length
    const children = this.row.under(this._list).length > 0
    const open = this._open.has('')
    const opened = this.row.at.openedAt(location.pathname, location.search)?.kind
    const tree = html`<uui-menu-item-list>
      <uui-menu-item
        label=${`${this.row.label} ${count}`}
        href=${url(this.row.at.href)}
        ?active=${opened === 'list' || opened === 'new'}
        .hasChildren=${children}
        .showChildren=${children && open}
        @show-children=${() => this.#toggle('', true)}
        @hide-children=${() => this.#toggle('', false)}
      >
        <umb-icon slot="icon" name=${this.row.icon}></umb-icon>
        <span slot="label">${this.row.label}</span>
        <crombolo-item-marks slot="label" .unique=${this.#markedAs('')}></crombolo-item-marks>
        <span slot="badge" class="count">${count}</span>
        ${this.#menu('folder', '', this.row.label)}
        ${open ? this.#entries('') : nothing}
      </uui-menu-item>
    </uui-menu-item-list>`
    return html`${this.#form()}
      ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
      ${tree}${this.#popovers}`
  }

  static styles = css`
    :host {
      display: block;
    }
    .count {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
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
      color: var(--uui-color-danger-standalone);
    }
  `
}
