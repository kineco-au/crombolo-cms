/** The file a type is defined in (story 501), in an editor that fills the view: a data type’s Source tab, or Source on a type’s Content tab. */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { CROMBOLO_TYPE_FILES_CONTEXT } from './type-files-context.js'
import { editorPath, sourceLanguage } from './type-tabs.js'
import './code-layout.js'
import './type-file-editor.js'

export default class CromboloTypeSourceViewElement extends UmbLitElement {
  static properties = {
    _files: { state: true },
    _source: { state: true },
    _problem: { state: true },
  }

  #context

  constructor() {
    super()
    this.consumeContext(CROMBOLO_TYPE_FILES_CONTEXT, (context) => {
      this.#context = context
      this.observe(context?.files, (files) => (this._files = files), '_files')
      this.observe(context?.source, (source) => (this._source = source), '_source')
      this.observe(context?.problem, (problem) => (this._problem = problem), '_problem')
    })
  }

  render() {
    if (!this._files?.source) return nothing
    return html`<crombolo-code-layout>
      <crombolo-type-file-editor
        label="Source"
        .language=${sourceLanguage(this._files.source)}
        .path=${editorPath(this._files.source.path)}
        .code=${this._source}
        ?readonly=${!this._files.editable?.source}
        .problem=${this._problem?.at === 'source' ? this._problem : undefined}
        @crombolo-edit=${(event) => this.#context?.setSource(event.detail)}></crombolo-type-file-editor>
    </crombolo-code-layout>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
  `
}

customElements.define('crombolo-type-source-view', CromboloTypeSourceViewElement)
