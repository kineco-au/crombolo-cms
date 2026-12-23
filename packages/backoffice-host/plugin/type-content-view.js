/**
 * A type's Content tab: Umbraco's design editor or, for a type defined in a file, that
 * file, chosen with Design | Source in the tab's own bar. A form's type has a list of its
 * fields in the design editor's place (story 747).
 */
import {
  loadContentTypeDesignEditor,
  UMB_CONTENT_TYPE_WORKSPACE_CONTEXT,
} from '@umbraco-cms/backoffice/content-type'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { isFormType } from './form-field-model.js'
import './form-type-fields.js'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'
import { contentShowing, hasSourceTab } from './type-tabs.js'
import './type-source-view.js'

export default class CromboloTypeContentViewElement extends UmbLitElement {
  static properties = {
    manifest: { attribute: false },
    _loaded: { state: true },
    _files: { state: true },
    _chosen: { state: true },
    _isForm: { state: true },
  }

  constructor() {
    super()
    loadContentTypeDesignEditor().then(() => (this._loaded = true))
    this.consumeContext(UMB_CONTENT_TYPE_WORKSPACE_CONTEXT, (context) => {
      this.observe(
        context?.structure.ownerContentType,
        (type) => {
          this._isForm = type ? isFormType(type, window.location.pathname) : undefined
        },
        '_isForm',
      )
    })
    this.consumeContext(CROMBOLO_TYPE_FILES_CONTEXT, (context) => {
      this.observe(context?.files, (files) => (this._files = files), '_files')
      this.observe(
        context?.problem,
        (problem) => {
          if (problem?.at === 'source') this._chosen = 'source'
        },
        '_problem',
      )
    })
  }

  render() {
    if (!this._loaded || this._isForm === undefined) return nothing
    const showing = contentShowing(this._files, this._chosen)
    if (showing === 'source')
      return html`<div id="bar">${this.#switch(showing)}</div>
        <crombolo-type-source-view></crombolo-type-source-view>`
    if (this._isForm)
      return html`<crombolo-form-type-fields>
        ${hasSourceTab(this._files) ? this.#switch(showing, 'actions') : nothing}
      </crombolo-form-type-fields>`
    return html`<umb-content-type-design-editor .manifest=${this.manifest}>
      ${hasSourceTab(this._files) ? this.#switch(showing, 'actions') : nothing}
    </umb-content-type-design-editor>`
  }

  #switch(showing, slot) {
    const choice = (value, label) =>
      html`<uui-button
        compact
        look=${showing === value ? 'primary' : 'outline'}
        color="default"
        label=${label}
        aria-pressed=${showing === value ? 'true' : 'false'}
        @click=${() => (this._chosen = value)}>${label}</uui-button>`
    return html`<uui-button-group slot=${slot ?? nothing} role="group" aria-label="View">
      ${choice('design', 'Design')}${choice('source', 'Source')}
    </uui-button-group>`
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
    }
    umb-content-type-design-editor,
    crombolo-form-type-fields,
    crombolo-type-source-view {
      flex: 1;
      min-height: 0;
    }
    #bar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      min-height: calc(var(--uui-size-16) + var(--uui-size-1));
      padding: 0 var(--uui-size-layout-1);
      border-bottom: 1px solid var(--uui-color-border);
      background: var(--uui-color-surface);
      box-sizing: border-box;
    }
  `
}

customElements.define('crombolo-type-content-view', CromboloTypeContentViewElement)
