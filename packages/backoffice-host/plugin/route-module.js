/**
 * Story 767: one route module, opened from Components' Routes row: its code, and the addresses
 * it answers. Saved in Main or the workspace chosen, asking first where that turns a protection off or hides a page;
 * read-only, saying why, where code is locked. A new one starts with a route in it, and is made
 * when it is saved.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { ask } from './ask.js'
import './code-layout.js'
import { actionButtons } from './dialog-actions.js'
import { moduleFileName, movedPath } from './module-model.js'
import { badgeStyles, routeBadges } from './route-badges.js'
import { routeFiles } from './routes-client.js'
import {
  afterCheck,
  mayCallWords,
  ROUTES,
  ROUTES_CHANGED,
  routesCount,
  routesReadOnlyWords,
} from './routes-model.js'
import './screen-banner.js'
import './type-file-editor.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

export default class CromboloRouteModuleElement extends UmbLitElement {
  static properties = {
    /** The module open, or undefined for a new one in `_folder`. */
    _path: { state: true },
    _folder: { state: true },
    _name: { state: true },
    _module: { state: true },
    _code: { state: true },
    _edited: { state: true },
    _because: { state: true },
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
    const opened = ROUTES.openedAt(location.pathname, location.search)
    if (opened?.kind === 'module') {
      if (opened.path === this._path) return
      this._path = opened.path
      this._folder = undefined
    } else if (opened?.kind === 'new') {
      const already = this._folder !== undefined
      this._path = undefined
      this._folder = opened.folder
      // Its folder renamed: what is written stays.
      if (already) return
      this._name = ''
    } else return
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
    const list = await routeFiles.list()
    if (path === this._path) this._module = (list.modules ?? []).find((m) => m.path === path)
  }

  #reload = () => this.#load()

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    window.addEventListener(WORKSPACE_CHOSEN, this.#reload)
    window.addEventListener(ROUTES_CHANGED, this.#renamed)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener(WORKSPACE_CHOSEN, this.#reload)
    window.removeEventListener(ROUTES_CHANGED, this.#renamed)
  }

  async #load() {
    const path = this._path
    this._problem = undefined
    const [text, list] = await Promise.all([
      path === undefined ? routeFiles.readNew() : routeFiles.read(path),
      routeFiles.list(),
    ])
    if (path !== this._path) return
    this._missing = !text.ok
    this._code = text.ok ? text.content : undefined
    if (path !== undefined) this._edited = undefined
    this._because = text.readOnlyBecause ?? list.readOnlyBecause ?? null
    this._module = (list.modules ?? []).find((m) => m.path === path)
  }

  async #save() {
    const making = this._path === undefined
    if (!making && this._edited === undefined) return
    const folder = this._folder
    const name = making ? moduleFileName(this._name) : this._path.split('/').pop()
    const path = making ? [folder, name].filter(Boolean).join('/') : this._path
    const content = this._edited ?? this._code
    this._saving = true
    this._problem = undefined
    try {
      const told = afterCheck(await routeFiles.check(path, content))
      if (told.next === 'problem') {
        this._problem = told.message
        return
      }
      if (told.next === 'ask' && !(await this.#sure(name, told.asks))) return
      const result = await (making
        ? routeFiles.create(folder, name, content)
        : routeFiles.save(path, content))
      if (!result.ok) {
        this._problem = result.message
        return
      }
    } finally {
      this._saving = false
    }
    this.#notifications?.peek('positive', { data: { message: 'Saved' } })
    window.dispatchEvent(new CustomEvent(ROUTES_CHANGED))
    if (making) window.history.replaceState(null, '', url(ROUTES.moduleHref(path)))
    else await this.#load()
  }

  #sure(name, asks) {
    return ask(this, {
      headline: `Save ${name}?`,
      content: html`${asks.map(
        ({ address, says }) => html`<p style="margin: 0"><code>${address}</code> ${says}.</p>`,
      )}`,
      confirmLabel: 'Save',
      color: 'positive',
    })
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

  #routes(routes) {
    return html`<ul slot="panel">
      ${routes.map(
        (route) => html`<li>
          <code>${route.address}</code>
          <span class="quiet">${route.methods.join(', ')}</span>
          <span class="quiet">${mayCallWords(route)}</span>
          ${routeBadges(route)}
        </li>`,
      )}
    </ul>`
  }

  render() {
    const making = this._path === undefined
    const name = making ? 'A new route' : this._path.split('/').pop()
    if (this._missing)
      return html`<umb-body-layout headline=${name}><p class="says">Not found.</p></umb-body-layout>`
    if (this._code === undefined)
      return html`<umb-body-layout headline=${name}><uui-loader></uui-loader></umb-body-layout>`
    const words = routesReadOnlyWords(this._because)
    const editable = !this._because
    const routes = this._module?.routes ?? []
    return html`<umb-body-layout headline=${name} main-no-padding>
      ${
        making
          ? nothing
          : html`<uui-tag slot="action-menu" look="secondary">${routesCount(routes.length)}</uui-tag>`
      }
      <div id="screen">
        ${
          making
            ? nothing
            : html`<crombolo-screen-banner
                .entityType=${'partial-view'}
                .unique=${`/routes/${this._path}`}
              ></crombolo-screen-banner>`
        }
        ${
          words
            ? html`<p class="locked" role="status"><uui-icon name="icon-lock"></uui-icon>${words}</p>`
            : nothing
        }
        ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
        ${making ? this.#nameField(editable) : nothing}
        <crombolo-code-layout .heading=${routes.length > 0 ? 'Routes' : undefined}>
          ${this.#routes(routes)}
          <umb-footer-layout slot="foot">
            ${actionButtons({
              kind: 'primary',
              label: 'Save',
              disabled: !editable || this._saving || (making && !this._name.trim()),
              onClick: () => this.#save(),
            })}
          </umb-footer-layout>
          <crombolo-type-file-editor
            label="Code"
            language="tsx"
            .path=${`/routes/${this._path ?? `${this._folder}/new.ts`}`.replace('//', '/')}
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

  static styles = [
    badgeStyles,
    css`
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
      code {
        font-weight: 700;
        overflow-wrap: anywhere;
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
    `,
  ]
}

if (!customElements.get('crombolo-route-module'))
  customElements.define('crombolo-route-module', CromboloRouteModuleElement)
