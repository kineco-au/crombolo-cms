/**
 * Story 747: a form's file in the code editor, its panel beside it: the form's type and action,
 * each a link, its entries, and its fields, any the markup leaves out marked. The panel follows
 * the file as it is changed, read by the server and never run.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_NOTIFICATION_CONTEXT } from '@umbraco-cms/backoffice/notification'
import { actionModuleHref } from './actions-model.js'
import { readOnlyWords } from './definition-tree-model.js'
import { actionButtons } from './dialog-actions.js'
import './code-layout.js'
import { formEntriesHref } from './form-entries-client.js'
import { editButton } from './main-own-screens.js'
import { howMainStands } from './main-read-only.js'
import './screen-banner.js'
import { readSiteForm, saidOfForm, saveSiteForm } from './site-forms-client.js'
import {
  entriesCount,
  formTypeHref,
  KEEP_ENTRIES,
  markedAs,
  problemWords,
  refusalLine,
} from './site-forms-model.js'
import './type-file-editor.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

/** How long after a change the panel is read again. */
const SETTLES_MS = 400

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

export class CromboloFormEditorElement extends UmbLitElement {
  static properties = {
    /** The form's file, by its path under `components/`. */
    path: {},
    _code: { state: true },
    _edited: { state: true },
    _because: { state: true },
    _main: { state: true },
    _missing: { state: true },
    _form: { state: true },
    _unread: { state: true },
    _refusal: { state: true },
    _saving: { state: true },
  }

  #notifications
  #settling
  #asked = 0

  constructor() {
    super()
    this.consumeContext(UMB_NOTIFICATION_CONTEXT, (context) => {
      this.#notifications = context
    })
  }

  #reload = () => this.#load()

  connectedCallback() {
    super.connectedCallback()
    window.addEventListener(WORKSPACE_CHOSEN, this.#reload)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    clearTimeout(this.#settling)
    window.removeEventListener(WORKSPACE_CHOSEN, this.#reload)
  }

  willUpdate(changed) {
    if (!changed.has('path')) return
    this._code = undefined
    this._form = undefined
    this.#load()
  }

  async #load() {
    clearTimeout(this.#settling)
    const { path } = this
    const asked = ++this.#asked
    this._refusal = undefined
    const [read, main] = await Promise.all([readSiteForm(path), howMainStands()])
    if (path !== this.path) return
    this._main = main
    this._missing = !read.ok
    this._code = read.ok ? read.content : undefined
    this._edited = undefined
    this._because = read.readOnlyBecause ?? undefined
    this.#say(asked, read)
  }

  /** What the file says; one that cannot be read keeps what it said last, and says why. */
  #say(asked, { ok, form, problem }) {
    if (asked !== this.#asked || !ok) return
    if (form) this._form = form
    this._unread = problem
  }

  #edit(code) {
    this._edited = code
    this._refusal = undefined
    clearTimeout(this.#settling)
    const { path } = this
    this.#settling = setTimeout(async () => {
      const asked = ++this.#asked
      this.#say(asked, await saidOfForm(path, code))
    }, SETTLES_MS)
  }

  async #save() {
    if (this._edited === undefined) return
    const saved = this._edited
    this._saving = true
    this._refusal = undefined
    const result = await saveSiteForm(this.path, saved)
    this._saving = false
    if (!result.ok) {
      this._refusal = result.message
      return
    }
    this.#notifications?.peek('positive', { data: { message: 'Saved' } })
    this._code = saved
    if (this._edited === saved) this._edited = undefined
  }

  #panel() {
    const form = this._form
    return html`<div slot="panel">
      ${this._unread ? html`<p role="status">${problemWords(this._unread)}</p>` : nothing}
      ${
        form
          ? html`<div>Type <a href=${url(formTypeHref(form.type))}>${form.type.name}</a></div>
              <div>
                Action
                ${
                  !form.action
                    ? html`<b>${KEEP_ENTRIES}</b>`
                    : form.action.module
                      ? html`<a href=${url(actionModuleHref(form.action.module))}
                          >${form.action.id}</a
                        >`
                      : html`<b>${form.action.id}</b>`
                }
              </div>
              ${
                form.entries
                  ? html`<div>
                      <a href=${formEntriesHref(form.entries.key)}
                        >${entriesCount(form.entries.count)}</a
                      >
                    </div>`
                  : nothing
              }
              <section aria-label="Fields">
                <strong>Fields</strong>
                <ul>
                  ${form.fields.map(
                    (field) => html`<li>
                      <code>${field.alias}</code>
                      ${field.placed ? nothing : html`<span class="left">Not placed</span>`}
                    </li>`,
                  )}
                </ul>
              </section>`
          : nothing
      }
    </div>`
  }

  render() {
    const name = this.path.split('/').pop()
    if (this._missing)
      return html`<umb-body-layout headline=${name}><p class="says">Not found.</p></umb-body-layout>`
    if (this._code === undefined)
      return html`<umb-body-layout headline=${name}><uui-loader></uui-loader></umb-body-layout>`
    const words = readOnlyWords('Forms', this._because)
    const unique = markedAs(this.path)
    return html`<umb-body-layout headline=${name} main-no-padding>
      <div id="screen">
        <crombolo-screen-banner
          .entityType=${'partial-view'}
          .unique=${unique}
        ></crombolo-screen-banner>
        ${
          words
            ? html`<p class="locked" role="status"><uui-icon name="icon-lock"></uui-icon>${words}</p>`
            : nothing
        }
        ${this._refusal ? html`<p class="problem" role="alert">${this._refusal}</p>` : nothing}
        <crombolo-code-layout heading="Form">
          ${this.#panel()}
          <umb-footer-layout slot="foot">
            ${
              this._main?.readOnly
                ? words
                  ? nothing
                  : editButton(this._main, { kind: 'types', item: unique, named: name })
                : actionButtons({
                    kind: 'primary',
                    label: 'Save',
                    disabled: Boolean(words) || this._saving,
                    onClick: () => this.#save(),
                  })
            }
          </umb-footer-layout>
          <crombolo-type-file-editor
            label="Code"
            language="tsx"
            .path=${unique}
            .code=${this._code}
            .problem=${refusalLine(this._refusal)}
            ?readonly=${Boolean(words) || this._main?.readOnly}
            @crombolo-edit=${(event) => this.#edit(event.detail)}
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
    [slot='panel'] {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-4) var(--uui-size-space-5);
    }
    [slot='panel'] p {
      margin: 0;
      color: var(--uui-color-danger-standalone);
    }
    a {
      color: var(--uui-color-interactive-emphasis);
      font-weight: 700;
    }
    section {
      padding-top: var(--uui-size-space-4);
      border-top: 1px solid var(--uui-color-border);
    }
    ul {
      list-style: none;
      margin: var(--uui-size-space-1) 0 0;
      padding: 0;
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--uui-size-space-3);
      min-height: 30px;
    }
    .left {
      flex: none;
      padding: 1px 9px;
      border-radius: 999px;
      background: var(--uui-color-warning);
      color: var(--uui-color-warning-contrast);
      font-size: var(--uui-type-small-size);
      font-weight: 700;
    }
    .locked,
    .problem {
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

if (!customElements.get('crombolo-form-editor'))
  customElements.define('crombolo-form-editor', CromboloFormEditorElement)
