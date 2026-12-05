/**
 * A page or block type's Template tab (story 501): its one template in an editor that
 * fills the tab, or, where it has none, the button that makes it.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'
import { editorPath, propertiesFound, propertyRead } from './type-tabs.js'
import './type-file-editor.js'

export default class CromboloTypeTemplateViewElement extends UmbLitElement {
  static properties = {
    _files: { state: true },
    _template: { state: true },
    _problem: { state: true },
    _making: { state: true },
    _panel: { state: true },
    _find: { state: true },
  }

  #context

  constructor() {
    super()
    this.consumeContext(CROMBOLO_TYPE_FILES_CONTEXT, (context) => {
      this.#context = context
      this.observe(context?.files, (files) => (this._files = files), '_files')
      this.observe(context?.template, (template) => (this._template = template), '_template')
      this.observe(context?.problem, (problem) => (this._problem = problem), '_problem')
    })
  }

  async #make() {
    this._making = true
    await this.#context?.newTemplate()
    this._making = false
  }

  render() {
    if (!this._files) return nothing
    if (this._template === null) return this.#empty()
    return html`<div id="layout">
      <crombolo-type-file-editor
      label="Template"
      .typeName=${this._files.name}
      language="tsx"
      .path=${editorPath(this._files.templatePath)}
      .code=${this._template}
      ?readonly=${!this._files.editable?.template}
      .problem=${this._problem?.at === 'template' ? this._problem : undefined}
      @crombolo-edit=${(event) => this.#context?.setTemplate(event.detail)}></crombolo-type-file-editor>
      ${this.#properties()}
    </div>`
  }

  #properties() {
    if (!this._panel)
      return html`<button id="rail" type="button" @click=${() => (this._panel = true)}>
        Properties
      </button>`
    const found = propertiesFound(this._files.properties ?? [], this._find ?? '')
    return html`<aside id="panel" aria-label="Properties">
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
          (property) => html`<li>
            <button
              type="button"
              ?disabled=${!this._files.editable?.template}
              @click=${() => this.#write(property.alias)}>
              <span>${property.name}</span>
              <small>${property.kind}</small>
            </button>
          </li>`,
        )}
      </ul>
    </aside>`
  }

  #write(alias) {
    this.renderRoot.querySelector('crombolo-type-file-editor')?.insert(propertyRead(alias))
  }

  #empty() {
    return html`<div id="empty">
      <h2>No template created</h2>
      <p>Create the markup template for this type.</p>
      ${
        this._files.editable?.template
          ? html`<uui-button
              look="primary"
              label="New template"
              .state=${this._making ? 'waiting' : undefined}
              @click=${this.#make}></uui-button>`
          : nothing
      }
    </div>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
      padding: var(--uui-size-layout-1);
      box-sizing: border-box;
    }
    #layout {
      display: flex;
      gap: var(--uui-size-space-3);
      height: 100%;
    }
    crombolo-type-file-editor {
      flex: 1;
      min-width: 0;
    }
    #rail {
      writing-mode: vertical-rl;
      padding: var(--uui-size-space-3) var(--uui-size-space-1);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
      cursor: pointer;
    }
    #rail:hover {
      background: var(--uui-color-surface-emphasis);
    }
    #panel {
      width: 260px;
      display: flex;
      flex-direction: column;
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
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
  `
}

customElements.define('crombolo-type-template-view', CromboloTypeTemplateViewElement)
