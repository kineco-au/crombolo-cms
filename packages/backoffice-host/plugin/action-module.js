/**
 * Story 645: one action module, opened from Components' Actions row: its code, its actions
 * and where each is used, saved where the tab is: Main, or the workspace's copy (story 722),
 * with the top of the screen any other file's has there ("Changed in Main"). Where code is
 * locked it opens read-only and says why. A new one (story 713) starts with an action in it,
 * and is made when it is saved. Story 728: what each action has intercepted, and by whose rule.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import {
  ACTIONS_CHANGED,
  createActionModule,
  listActions,
  readActionModule,
  readNewAction,
  saveActionModule,
} from './actions-client.js'
import {
  actionModuleHref,
  actionsAsEdited,
  actionsCount,
  actionsReadOnlyWords,
  codeHref,
  interceptedOf,
  midLine,
  moduleFileName,
  movedPath,
  openedAt,
  ruleOf,
  usedByHref,
  usersOf,
} from './actions-model.js'
import { actionButtons } from './dialog-actions.js'
import './code-layout.js'
import './screen-banner.js'
import './type-file-editor.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

export default class CromboloActionModuleElement extends UmbLitElement {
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
    const opened = openedAt(location.pathname, location.search)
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
    const list = await listActions()
    if (path === this._path) this._module = (list.modules ?? []).find((m) => m.path === path)
  }

  #reload = () => this.#load()

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    window.addEventListener(WORKSPACE_CHOSEN, this.#reload)
    window.addEventListener(ACTIONS_CHANGED, this.#renamed)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener(WORKSPACE_CHOSEN, this.#reload)
    window.removeEventListener(ACTIONS_CHANGED, this.#renamed)
  }

  async #load() {
    const path = this._path
    this._problem = undefined
    const [text, list] = await Promise.all([
      path === undefined ? readNewAction() : readActionModule(path),
      listActions(),
    ])
    if (path !== this._path) return
    this._missing = !text.ok
    this._code = text.ok ? text.content : undefined
    if (path !== undefined) this._edited = undefined
    this._because = list.readOnlyBecause ?? text.readOnlyBecause ?? null
    this._module = (list.modules ?? []).find((m) => m.path === path)
  }

  async #save() {
    if (this._path === undefined) return this.#create()
    if (this._edited === undefined) return
    this._saving = true
    this._problem = undefined
    const result = await saveActionModule(this._path, this._edited)
    this._saving = false
    if (!result.ok) {
      this._problem = result.message
      return
    }
    this.#notifications?.peek('positive', { data: { message: 'Saved' } })
    window.dispatchEvent(new CustomEvent(ACTIONS_CHANGED))
    await this.#load()
  }

  async #create() {
    const folder = this._folder
    const name = moduleFileName(this._name)
    this._saving = true
    this._problem = undefined
    const result = await createActionModule(folder, name, this._edited ?? this._code)
    this._saving = false
    if (!result.ok) {
      this._problem = result.message
      return
    }
    this.#notifications?.peek('positive', { data: { message: 'Saved' } })
    window.dispatchEvent(new CustomEvent(ACTIONS_CHANGED))
    const path = folder ? `${folder}/${name}` : name
    window.history.replaceState(null, '', url(actionModuleHref(path)))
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

  /** Words, linked to the file they are about when that is another than this one. */
  #from({ says, path }) {
    return path && path !== `actions/${this._path}`
      ? html`<a href=${url(codeHref(path))}>${says}</a>`
      : says
  }

  #intercepted(action) {
    const found = interceptedOf(action)
    const rule = ruleOf(action)
    return html`<span class="used"
        >Intercepted:
        ${
          found.length === 0
            ? 'nothing'
            : found.map(
                (one, n) =>
                  html`${n > 0 ? ', ' : ''}${this.#from(one.ours ? { ...one, says: midLine(one.says) } : one)}`,
              )
        }</span
      >${
        rule
          ? html`<span class="used">Rule: ${this.#from({ ...rule, says: midLine(rule.says) })}</span>`
          : nothing
      }`
  }

  #actions(actions) {
    return html`<ul slot="panel">
      ${actions.map(
        (action) => html`<li>
          <code>${action.id}</code>
          ${
            action.usedBy.length > 0
              ? html`<span class="used"
                  >Used by
                  ${usersOf(action).map(
                    (use, n) =>
                      html`${n > 0 ? ', ' : ''}<a href=${url(usedByHref(use))}>${use.name}</a>`,
                  )}</span
                >`
              : nothing
          }
          ${action.unsaved ? nothing : this.#intercepted(action)}
        </li>`,
      )}
    </ul>`
  }

  render() {
    const making = this._path === undefined
    const name = making ? 'A new action' : this._path.split('/').pop()
    if (this._missing)
      return html`<umb-body-layout headline=${name}><p class="says">Not found.</p></umb-body-layout>`
    if (this._code === undefined)
      return html`<umb-body-layout headline=${name}><uui-loader></uui-loader></umb-body-layout>`
    const words = actionsReadOnlyWords(this._because)
    const editable = !this._because
    const actions = actionsAsEdited(this._module, this._code, this._edited)
    // While the update view asks something it takes the screen's place, as on any file's screen.
    const banner = making
      ? nothing
      : html`<crombolo-screen-banner
          .entityType=${'partial-view'}
          .unique=${`/actions/${this._path}`}
        ></crombolo-screen-banner>`
    return html`<umb-body-layout headline=${name} main-no-padding>
      ${
        making
          ? nothing
          : html`<uui-tag slot="action-menu" look="secondary">${actionsCount(actions.length)}</uui-tag>`
      }
      <div id="screen">
        ${banner}
        ${
          words
            ? html`<p class="locked" role="status"><uui-icon name="icon-lock"></uui-icon>${words}</p>`
            : nothing
        }
        ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
        ${making ? this.#nameField(editable) : nothing}
        <crombolo-code-layout .heading=${actions.length > 0 ? 'Actions' : undefined}>
          ${this.#actions(actions)}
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
            .path=${`/actions/${this._path ?? `${this._folder}/new.ts`}`.replace('//', '/')}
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
    uui-tag {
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
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
    .used {
      color: var(--uui-color-text-alt);
      font-size: var(--uui-type-small-size);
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
    }
  `
}

if (!customElements.get('crombolo-action-module'))
  customElements.define('crombolo-action-module', CromboloActionModuleElement)
