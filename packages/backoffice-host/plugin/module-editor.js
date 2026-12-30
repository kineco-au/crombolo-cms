/**
 * The editor of a module of server code, opened from its row of Components: Actions (story 645),
 * Routes (story 767) and Middleware (story 770). Its code, and what is in it; saved where the tab
 * is, Main or the workspace's copy; read-only, saying why, where code is locked. A new one starts
 * with code in it, and is made when it is saved. A row says what it is in `row`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import './code-layout.js'
import { actionButtons } from './dialog-actions.js'
import { editButton } from './main-own-screens.js'
import { howMainStands } from './main-read-only.js'
import { editorAfter, movedPath, newModulePath } from './module-model.js'
import './screen-banner.js'
import './type-file-editor.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

export const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

/**
 * What makes an editor one row's: `making`, a new one's title; `heading`, the panel's; `folder`
 * under `components/`; `changed`, the event told on `window` once something is; `at`, its
 * `moduleRow`; `files`, its `moduleFiles`; `readOnlyWords(because)`; `items(module, code, edited)`,
 * what the panel lists, `item(one, path)` drawing one and `count(n)` counting them; and
 * `before(host, { name, path, content })`, where a row has it, asked before a save: an answer
 * stops the save, its `message` shown.
 */
export class CromboloModuleEditorElement extends UmbLitElement {
  static properties = {
    /** The module open, or undefined for a new one in `_folder`. */
    _path: { state: true },
    _folder: { state: true },
    _name: { state: true },
    _module: { state: true },
    _code: { state: true },
    _edited: { state: true },
    _because: { state: true },
    _main: { state: true },
    _missing: { state: true },
    _problem: { state: true },
    _saving: { state: true },
  }

  #notifications

  constructor() {
    super()
    this.consumeContext(UMB_NOTIFICATION_CONTEXT, (context) => {
      this.#notifications = context
    })
  }

  #follow = () => {
    const opened = this.row.at.openedAt(location.pathname, location.search)
    const next = editorAfter({ path: this._path, folder: this._folder }, opened)
    if (!next) return
    this._path = next.path
    this._folder = next.folder
    if (!next.fresh) return
    this._name = ''
    this._code = undefined
    this._module = undefined
    this._edited = undefined
    this.#load()
  }

  /** The module open was renamed: what is written stays, under its new name. */
  #renamed = async (event) => {
    const { from, to } = event.detail ?? {}
    const path = to && this._path !== undefined && movedPath(this._path, from, to)
    if (!path) return
    this._path = path
    const list = await this.row.files.list()
    if (path === this._path) this.#take(list)
  }

  #take(list) {
    this._module = (list.modules ?? []).find((m) => m.path === this._path)
  }

  #reload = () => this.#load()

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    window.addEventListener(WORKSPACE_CHOSEN, this.#reload)
    window.addEventListener(this.row.changed, this.#renamed)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener(WORKSPACE_CHOSEN, this.#reload)
    window.removeEventListener(this.row.changed, this.#renamed)
  }

  async #load() {
    const { files } = this.row
    const path = this._path
    this._problem = undefined
    const [text, list, main] = await Promise.all([
      path === undefined ? files.readNew() : files.read(path),
      files.list(),
      howMainStands(),
    ])
    if (path !== this._path) return
    this._main = main
    this._missing = !text.ok
    this._code = text.ok ? text.content : undefined
    if (path !== undefined) this._edited = undefined
    this._because = text.readOnlyBecause ?? list.readOnlyBecause ?? null
    this.#take(list)
  }

  async #save() {
    const { before, files, at, changed } = this.row
    const making = this._path === undefined
    if (!making && this._edited === undefined) return
    const folder = this._folder
    const path = making ? newModulePath(folder, this._name) : this._path
    const name = path.split('/').pop()
    const content = this._edited ?? this._code
    this._saving = true
    this._problem = undefined
    try {
      const stopped = before && (await before(this, { name, path, content }))
      const result =
        stopped ??
        (await (making ? files.create(folder, name, content) : files.save(path, content)))
      if (stopped || !result.ok) {
        this._problem = result.message
        return
      }
    } finally {
      this._saving = false
    }
    this.#notifications?.peek('positive', { data: { message: 'Saved' } })
    window.dispatchEvent(new CustomEvent(changed))
    if (making) window.history.replaceState(null, '', url(at.moduleHref(path)))
    else await this.#load()
  }

  #nameField(editable) {
    return html`<uui-form-layout-item>
      <uui-label slot="label">Name</uui-label>
      <uui-input
        label="Name"
        .value=${this._name}
        ?readonly=${!editable}
        @input=${(event) => {
          this._name = event.target.value
        }}
      ></uui-input>
    </uui-form-layout-item>`
  }

  render() {
    const { row } = this
    const making = this._path === undefined
    const name = making ? row.making : this._path.split('/').pop()
    if (this._missing)
      return html`<umb-body-layout headline=${name}><p class="says">Not found.</p></umb-body-layout>`
    if (this._code === undefined)
      return html`<umb-body-layout headline=${name}><uui-loader></uui-loader></umb-body-layout>`
    const words = row.readOnlyWords(this._because)
    const editable = !this._because && !this._main?.readOnly
    const items = row.items(this._module, this._code, this._edited)
    // While the update view asks something the banner takes the screen's place, as on any file's.
    return html`<umb-body-layout headline=${name} main-no-padding>
      ${
        making
          ? nothing
          : html`<uui-tag slot="action-menu" look="secondary">${row.count(items.length)}</uui-tag>`
      }
      <div id="screen">
        ${
          making
            ? nothing
            : html`<crombolo-screen-banner
                .entityType=${'partial-view'}
                .unique=${`/${row.folder}/${this._path}`}
              ></crombolo-screen-banner>`
        }
        ${
          words
            ? html`<p class="locked" role="status"><uui-icon name="icon-lock"></uui-icon>${words}</p>`
            : nothing
        }
        ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
        ${making ? this.#nameField(editable) : nothing}
        <crombolo-code-layout .heading=${items.length > 0 ? row.heading : undefined}>
          <ul slot="panel">
            ${items.map((one) => html`<li>${row.item(one, this._path)}</li>`)}
          </ul>
          <umb-footer-layout slot="foot">
            ${
              this._main?.readOnly
                ? this._because
                  ? nothing
                  : editButton(this._main, {
                      kind: 'types',
                      item: making ? '' : `/${row.folder}/${this._path}`,
                      named: name,
                    })
                : actionButtons({
                    kind: 'primary',
                    label: 'Save',
                    disabled: !editable || this._saving || (making && !this._name.trim()),
                    onClick: () => this.#save(),
                  })
            }
          </umb-footer-layout>
          <crombolo-type-file-editor
            label="Code"
            language="tsx"
            .path=${`/${row.folder}/${this._path ?? `${this._folder}/new.ts`}`.replace('//', '/')}
            .code=${this._code}
            ?readonly=${!editable}
            @crombolo-edit=${(event) => {
              this._edited = event.detail
            }}
          ></crombolo-type-file-editor>
        </crombolo-code-layout>
      </div>
    </umb-body-layout>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    uui-tag[slot] {
      margin-right: var(--uui-size-layout-1);
    }
    #screen {
      display: flex;
      flex-direction: column;
      height: 100%;
    }
    crombolo-screen-banner[fills] ~ * {
      display: none;
    }
    crombolo-code-layout {
      flex: 1;
      min-height: 200px;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0 var(--uui-size-space-5) var(--uui-size-space-2);
    }
    li {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-1);
      padding: var(--uui-size-space-3) 0;
      border-bottom: 1px solid var(--uui-color-border);
    }
    li:last-child {
      border-bottom: 0;
    }
    .quiet {
      color: var(--uui-color-text-alt);
    }
    .locked,
    .problem,
    uui-form-layout-item {
      margin: 0;
      padding: var(--uui-size-space-4) var(--uui-size-layout-1);
      border-bottom: 1px solid var(--uui-color-border);
      background: var(--uui-color-surface);
    }
    .locked {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      color: var(--uui-color-text-alt);
    }
    .problem {
      color: var(--uui-color-danger-standalone);
      white-space: pre-line;
    }
  `
}
