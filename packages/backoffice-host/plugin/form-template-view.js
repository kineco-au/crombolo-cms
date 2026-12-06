/**
 * A form's Template tab (story 096): its component in an editor that fills the tab, the
 * form's fields in a Properties panel that writes one where the cursor is, and, for a
 * form with none, the button that makes it. Saved by the form editor's Save.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { newFormTemplate, readFormTemplate, saveFormTemplate } from './forms-client.js'
import { editorPath, propertiesFound } from './type-tabs.js'
import './type-file-editor.js'

/** What choosing a field writes into a form's component: the whole field. */
export const fieldRead = (alias) => `{fields.${alias}}`

export class CromboloFormTemplateViewElement extends UmbLitElement {
  static properties = {
    form: { type: String },
    _template: { state: true },
    _code: { state: true },
    _problem: { state: true },
    _making: { state: true },
    _panel: { state: true },
    _find: { state: true },
  }

  updated(changed) {
    if (changed.has('form') && this.form) this.#load()
  }

  async #load() {
    const answer = await readFormTemplate(this.form)
    this._template = answer.ok ? answer.body : undefined
    this._code = this._template?.content ?? null
    this._problem = undefined
    this.#announce()
  }

  /** Tells the form editor whether its Save has anything to write here. */
  #announce() {
    this.dispatchEvent(
      new CustomEvent('crombolo-template-state', { detail: { editable: this.editable } }),
    )
  }

  async #make() {
    this._making = true
    const made = await newFormTemplate(this.form)
    this._making = false
    if (made.ok) await this.#load()
    else this._problem = { message: made.body.message }
  }

  /** Saves the component; false, with the problem shown, where it is refused. */
  async save() {
    if (!this._template || this._code === null) return true
    const saved = await saveFormTemplate(this.form, this._code)
    if (saved.ok) {
      this._problem = undefined
      this._template = { ...this._template, content: this._code }
      return true
    }
    this._problem = { message: saved.body.message, line: saved.body.line }
    return false
  }

  /** Whether there is anything Save may write here. */
  get editable() {
    return Boolean(this._template?.editable && this._template.content !== null)
  }

  render() {
    if (!this._template) return nothing
    if (this._template.content === null) return this.#empty()
    return html`<div id="layout">
      <crombolo-type-file-editor
        label="Template"
        language="tsx"
        .path=${editorPath(this._template.path)}
        .code=${this._code}
        ?readonly=${!this._template.editable}
        .problem=${this._problem}
        @crombolo-edit=${(event) => {
          this._code = event.detail
        }}></crombolo-type-file-editor>
      ${this.#fields()}
    </div>`
  }

  #fields() {
    const found = propertiesFound(
      this._template.fields.map((field) => ({
        name: field.caption,
        alias: field.alias,
        kind: field.type,
      })),
      this._find ?? '',
    )
    return html`<button
        id="rail"
        type="button"
        aria-expanded=${this._panel ? 'true' : 'false'}
        @click=${() => (this._panel = true)}>
        Properties
      </button>
      <aside id="panel" aria-label="Properties" ?open=${this._panel} ?inert=${!this._panel}>
        <div id="panel-top">
          <uui-input
            label="Find"
            placeholder="Find…"
            .value=${this._find ?? ''}
            @input=${(event) => (this._find = event.target.value)}></uui-input>
          <uui-button compact label="Close" @click=${() => (this._panel = false)}>
            <uui-icon name="icon-arrow-right"></uui-icon>
          </uui-button>
        </div>
        <ul>
          ${found.map(
            (field) => html`<li>
              <button
                type="button"
                ?disabled=${!this._template.editable}
                @click=${() =>
                  this.renderRoot
                    .querySelector('crombolo-type-file-editor')
                    ?.insert(fieldRead(field.alias))}>
                <span>${field.name || field.alias}</span>
                <small>${field.kind}</small>
              </button>
            </li>`,
          )}
        </ul>
      </aside>`
  }

  #empty() {
    return html`<div id="empty">
      <h2>No template created</h2>
      <p>Create the markup template for this form.</p>
      ${
        this._template.editable
          ? html`<uui-button
              look="primary"
              label="New template"
              .state=${this._making ? 'waiting' : undefined}
              @click=${this.#make}></uui-button>`
          : nothing
      }
      ${this._problem ? html`<p class="problem">${this._problem.message}</p>` : nothing}
    </div>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    #layout {
      position: relative;
      display: flex;
      height: 100%;
      min-height: 60vh;
      overflow: hidden;
    }
    crombolo-type-file-editor {
      flex: 1;
      min-width: 0;
      isolation: isolate;
    }
    #rail {
      writing-mode: vertical-rl;
      padding: var(--uui-size-space-3) var(--uui-size-space-1);
      border: 0;
      border-left: 1px solid var(--uui-color-border);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
      cursor: pointer;
    }
    #rail:hover {
      background: var(--uui-color-surface-emphasis);
    }
    #panel {
      position: absolute;
      top: 0;
      right: 0;
      bottom: 0;
      z-index: 1;
      width: 260px;
      max-width: 100%;
      display: flex;
      flex-direction: column;
      border-left: 1px solid var(--uui-color-border);
      background: var(--uui-color-surface);
      box-shadow: var(--uui-shadow-depth-3);
      transform: translateX(100%);
      visibility: hidden;
      transition:
        transform 200ms ease,
        visibility 200ms;
    }
    #panel[open] {
      transform: none;
      visibility: visible;
    }
    @media (prefers-reduced-motion: reduce) {
      #panel {
        transition: none;
      }
    }
    #panel-top {
      display: flex;
      gap: var(--uui-size-space-2);
      padding: var(--uui-size-space-3);
    }
    #panel-top uui-input {
      flex: 1;
    }
    #panel ul {
      list-style: none;
      margin: 0;
      padding: 0 0 var(--uui-size-space-3);
      overflow: auto;
    }
    #panel li button {
      display: flex;
      justify-content: space-between;
      gap: var(--uui-size-space-3);
      width: 100%;
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
      border: 0;
      background: none;
      color: var(--uui-color-text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    #panel li button:hover:not([disabled]) {
      background: var(--uui-color-surface-emphasis);
    }
    #panel li small {
      color: var(--uui-color-text-alt);
    }
    #empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--uui-size-space-3);
      min-height: 50vh;
      text-align: center;
    }
    #empty h2,
    #empty p {
      margin: 0;
    }
    .problem {
      color: var(--uui-color-danger);
    }
  `
}

customElements.define('crombolo-form-template-view', CromboloFormTemplateViewElement)
