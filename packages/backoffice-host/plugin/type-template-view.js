/**
 * A page or block type's Template tab (story 501): its one template in an editor that
 * fills the tab, or, where it has none, the button that makes it.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { listActions } from './actions-client.js'
import { actionModuleHref, actionsUsedIn, actionUsesIn, moduleOfAction } from './actions-model.js'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'
import { editorPath, propertiesFound, propertyRead } from './type-tabs.js'
import './code-layout.js'
import './type-file-editor.js'

export default class CromboloTypeTemplateViewElement extends UmbLitElement {
  static properties = {
    _files: { state: true },
    _template: { state: true },
    _problem: { state: true },
    _making: { state: true },
    _find: { state: true },
    _actions: { state: true },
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

  /** Story 645: the site's actions, read once the template is seen to use one. */
  #actionsAsked = false

  #ids() {
    const file = this._files?.templatePath?.replace(/^components\//, '') ?? ''
    const ids = actionsUsedIn(this._template ?? '', file)
    if (ids.length > 0 && !this.#actionsAsked) {
      this.#actionsAsked = true
      listActions().then((list) => {
        if (list.ok) this._actions = list
      })
    }
    return ids
  }

  /** Each action the code names, linked to its module's screen. */
  #codeLinks() {
    if (this.#ids().length === 0) return []
    const file = this._files?.templatePath?.replace(/^components\//, '') ?? ''
    return actionUsesIn(this._template ?? '', file).flatMap((use) => {
      const module = moduleOfAction(this._actions, use.id)
      return module
        ? [{ text: use.shown, url: new URL(actionModuleHref(module.path), document.baseURI).href }]
        : []
    })
  }

  #uses() {
    const ids = this.#ids()
    if (ids.length === 0) return nothing
    const at = (path) => {
      const url = new URL(path, document.baseURI)
      return url.pathname + url.search
    }
    return html`<section aria-labelledby="uses-heading">
      <h3 id="uses-heading">Actions it uses</h3>
      <ul id="uses">
        ${ids.map((id) => {
          const module = moduleOfAction(this._actions, id)
          return html`<li>
            <uui-icon name="icon-flash"></uui-icon>
            ${module ? html`<a href=${at(actionModuleHref(module.path))}>${id}</a>` : html`<code>${id}</code>`}
          </li>`
        })}
      </ul>
    </section>`
  }

  render() {
    if (!this._files) return nothing
    if (this._template === null) return this.#empty()
    const properties = this._files.properties ?? []
    const holds = properties.length > 0 || this.#ids().length > 0
    return html`<crombolo-code-layout .heading=${holds ? 'Properties' : undefined}>
      <div slot="panel">
        ${properties.length > 0 ? this.#properties(properties) : nothing}
        ${this.#uses()}
      </div>
      <crombolo-type-file-editor
        label="Template"
        .typeName=${this._files.name}
        language="tsx"
        .path=${editorPath(this._files.templatePath)}
        .code=${this._template}
        ?readonly=${!this._files.editable?.template}
        .links=${this.#codeLinks()}
        .problem=${this._problem?.at === 'template' ? this._problem : undefined}
        @crombolo-edit=${(event) => this.#context?.setTemplate(event.detail)}></crombolo-type-file-editor>
    </crombolo-code-layout>`
  }

  #properties(properties) {
    return html`<uui-input
        label="Find"
        placeholder="Find…"
        .value=${this._find ?? ''}
        @input=${(event) => (this._find = event.target.value)}></uui-input>
      <ul id="properties">
        ${propertiesFound(properties, this._find ?? '').map(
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
      </ul>`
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
    }
    uui-input {
      display: flex;
      margin: var(--uui-size-space-3) var(--uui-size-space-5);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0 0 var(--uui-size-space-3);
    }
    li button {
      display: flex;
      justify-content: space-between;
      gap: var(--uui-size-space-3);
      width: 100%;
      padding: var(--uui-size-space-2) var(--uui-size-space-5);
      border: 0;
      background: none;
      color: var(--uui-color-text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    li button:hover:not([disabled]) {
      background: var(--uui-color-surface-emphasis);
    }
    li small {
      color: var(--uui-color-text-alt);
    }
    section {
      padding: var(--uui-size-space-4) var(--uui-size-space-5);
    }
    #properties + section {
      border-top: 1px solid var(--uui-color-border);
    }
    h3 {
      margin: 0 0 var(--uui-size-space-3);
      font-size: var(--uui-type-default-size);
      line-height: 1.4;
    }
    #uses {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
      padding: 0;
    }
    #uses a {
      color: var(--uui-color-interactive-emphasis);
    }
    #uses li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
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
