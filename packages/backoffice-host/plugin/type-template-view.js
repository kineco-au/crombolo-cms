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
import './type-file-editor.js'

export default class CromboloTypeTemplateViewElement extends UmbLitElement {
  static properties = {
    _files: { state: true },
    _template: { state: true },
    _problem: { state: true },
    _making: { state: true },
    _panel: { state: true },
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

  #uses() {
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
    if (this.#uses().length === 0) return []
    const file = this._files?.templatePath?.replace(/^components\//, '') ?? ''
    return actionUsesIn(this._template ?? '', file).flatMap((use) => {
      const module = moduleOfAction(this._actions, use.id)
      return module
        ? [{ text: use.shown, url: new URL(actionModuleHref(module.path), document.baseURI).href }]
        : []
    })
  }

  #usesAside() {
    const ids = this.#uses()
    if (ids.length === 0) return nothing
    const at = (path) => {
      const url = new URL(path, document.baseURI)
      return url.pathname + url.search
    }
    return html`<aside id="uses" aria-labelledby="uses-heading">
      <h2 id="uses-heading">Actions it uses</h2>
      <ul>
        ${ids.map((id) => {
          const module = moduleOfAction(this._actions, id)
          return html`<li>
            <uui-icon name="icon-flash"></uui-icon>
            ${module ? html`<a href=${at(actionModuleHref(module.path))}>${id}</a>` : html`<code>${id}</code>`}
          </li>`
        })}
      </ul>
    </aside>`
  }

  render() {
    if (!this._files) return nothing
    if (this._template === null) return this.#empty()
    // Properties comes first, as the code editor keeps Tab for indenting; it is drawn after it.
    return html`<div id="layout">
      ${this.#properties()}
      ${this.#usesAside()}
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
    </div>`
  }

  #properties() {
    const found = propertiesFound(this._files.properties ?? [], this._find ?? '')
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
    }
    #layout {
      position: relative;
      display: flex;
      height: 100%;
      overflow: hidden;
    }
    crombolo-type-file-editor {
      flex: 1;
      min-width: 0;
      isolation: isolate;
    }
    #uses {
      order: 1;
      flex: 0 0 220px;
      padding: var(--uui-size-space-4);
      border-left: 1px solid var(--uui-color-border);
      background: var(--uui-color-surface);
      overflow: auto;
    }
    #uses h2 {
      margin: 0 0 var(--uui-size-space-3);
      font-size: var(--uui-type-default-size);
    }
    #uses ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-2);
    }
    #uses li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
    }
    #rail {
      order: 2;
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
  `
}

customElements.define('crombolo-type-template-view', CromboloTypeTemplateViewElement)
