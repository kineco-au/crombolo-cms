/**
 * Story 645: one action module, opened from Components' Actions row: its code, its actions
 * and where each is used, saved in Main. In a workspace, or where code is locked, it opens
 * read-only and says why.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import {
  ACTIONS_CHANGED,
  listActions,
  readActionModule,
  saveActionModule,
} from './actions-client.js'
import { actionsCount, actionsReadOnlyWords, usedByHref } from './actions-model.js'
import { actionButtons } from './dialog-actions.js'
import './type-file-editor.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

export default class CromboloActionModuleElement extends UmbLitElement {
  static properties = {
    _path: { state: true },
    _module: { state: true },
    _code: { state: true },
    _because: { state: true },
    _missing: { state: true },
    _problem: { state: true },
    _saving: { state: true },
  }

  #notifications
  #edited

  constructor() {
    super()
    this.consumeContext(UMB_NOTIFICATION_CONTEXT, (context) => {
      this.#notifications = context
    })
  }

  #follow = () => {
    const path = new URLSearchParams(location.search).get('module') ?? ''
    if (path === this._path) return
    this._path = path
    this.#load()
  }

  #reload = () => this.#load()

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    window.addEventListener(WORKSPACE_CHOSEN, this.#reload)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener(WORKSPACE_CHOSEN, this.#reload)
  }

  async #load() {
    const path = this._path
    this._problem = undefined
    const [text, list] = await Promise.all([readActionModule(path), listActions()])
    if (path !== this._path) return
    this._missing = !text.ok
    this._code = text.ok ? text.content : undefined
    this.#edited = undefined
    this._because = list.readOnlyBecause ?? text.readOnlyBecause ?? null
    this._module = (list.modules ?? []).find((m) => m.path === path)
  }

  async #save() {
    if (this.#edited === undefined) return
    this._saving = true
    this._problem = undefined
    const result = await saveActionModule(this._path, this.#edited)
    this._saving = false
    if (!result.ok) {
      this._problem = result.message
      return
    }
    this.#notifications?.peek('positive', { data: { message: 'Saved' } })
    window.dispatchEvent(new CustomEvent(ACTIONS_CHANGED))
    await this.#load()
  }

  #actions() {
    const actions = this._module?.actions ?? []
    return html`<aside aria-labelledby="actions-heading">
      <h2 id="actions-heading">Actions</h2>
      <ul>
        ${actions.map(
          (action) => html`<li>
            <code>${action.id}</code>
            ${
              action.usedBy.length > 0
                ? html`<span class="used"
                    >Used by
                    ${action.usedBy.map(
                      (use, n) =>
                        html`${n > 0 ? ', ' : ''}<a href=${url(usedByHref(use))}>${use.name}</a>`,
                    )}</span
                  >`
                : nothing
            }
          </li>`,
        )}
      </ul>
    </aside>`
  }

  render() {
    const name = this._path?.split('/').pop() || 'Actions'
    if (this._missing)
      return html`<umb-body-layout headline=${name}><p class="says">Not found.</p></umb-body-layout>`
    if (this._code === undefined)
      return html`<umb-body-layout headline=${name}><uui-loader></uui-loader></umb-body-layout>`
    // The links and Save come before the code editor, which keeps Tab for indenting; they
    // are drawn beside and below it.
    const words = actionsReadOnlyWords(this._because)
    const editable = !this._because
    const count = this._module?.actions.length ?? 0
    return html`<umb-body-layout headline=${name}>
      <uui-tag slot="action-menu" look="secondary">${actionsCount(count)}</uui-tag>
      ${
        words
          ? html`<p class="locked" role="status"><uui-icon name="icon-lock"></uui-icon>${words}</p>`
          : nothing
      }
      ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
      <div id="layout">
        ${this.#actions()}
        <div id="foot">
          ${actionButtons({
            kind: 'primary',
            label: 'Save',
            disabled: !editable || this._saving,
            onClick: () => this.#save(),
          })}
        </div>
        <crombolo-type-file-editor
          label="Code"
          language="tsx"
          .path=${`/actions/${this._path}`}
          .code=${this._code}
          ?readonly=${!editable}
          @crombolo-edit=${(event) => {
            this.#edited = event.detail
          }}
        ></crombolo-type-file-editor>
      </div>
    </umb-body-layout>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    #layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 260px;
      grid-template-areas:
        'code aside'
        'foot foot';
      gap: var(--uui-size-space-4);
    }
    crombolo-type-file-editor {
      grid-area: code;
      min-width: 0;
      --crombolo-code-height: calc(100dvh - 320px);
    }
    #foot {
      grid-area: foot;
      display: flex;
      justify-content: flex-end;
    }
    aside {
      grid-area: aside;
      padding: var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      align-self: flex-start;
    }
    aside h2 {
      margin: 0 0 var(--uui-size-space-3);
      font-size: var(--uui-type-default-size);
    }
    aside ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
    }
    aside li {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-1);
    }
    .used {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
    }
    .locked {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      margin: 0 0 var(--uui-size-space-4);
      color: var(--uui-color-text-alt);
    }
    .problem {
      margin: 0 0 var(--uui-size-space-4);
      color: var(--uui-color-danger-standalone);
    }
  `
}

if (!customElements.get('crombolo-action-module'))
  customElements.define('crombolo-action-module', CromboloActionModuleElement)
