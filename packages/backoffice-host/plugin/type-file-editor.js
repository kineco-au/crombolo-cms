/**
 * The full-size code editor a type's Template and Source tabs show (story 501), with a
 * refusal marked at its line. `crombolo-type-file-editor`.
 */
import '@umbraco-cms/backoffice/code-editor'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { openingFile } from './tsx-editors.js'
import { refusalMarker } from './type-tabs.js'

export class CromboloTypeFileEditorElement extends UmbLitElement {
  static properties = {
    code: { attribute: false },
    label: {},
    language: {},
    typeName: {},
    path: {},
    readonly: { type: Boolean },
    problem: { attribute: false },
  }

  updated(changed) {
    if (changed.has('problem')) this.#mark()
  }

  async #mark() {
    const editor = this.renderRoot.querySelector('umb-code-editor')?.editor?.monacoEditor
    const model = editor?.getModel?.()
    if (!model) return
    const { monaco } = await import('@umbraco-cms/backoffice/external/monaco-editor')
    const at = refusalMarker(
      this.problem,
      this.problem?.line ? model.getLineLength(this.problem.line) : 0,
    )
    monaco.editor.setModelMarkers(
      model,
      'crombolo-save',
      at ? [{ ...at, severity: monaco.MarkerSeverity.Error }] : [],
    )
    if (at) editor.revealLineInCenter(at.startLineNumber)
  }

  /** Writes `text` at the cursor. */
  insert(text) {
    const editor = this.renderRoot.querySelector('umb-code-editor')
    editor?.insert(text)
    editor?.editor?.monacoEditor?.focus()
  }

  #input(event) {
    this.dispatchEvent(new CustomEvent('crombolo-edit', { detail: event.target.code }))
  }

  render() {
    if (this.code === undefined) return nothing
    openingFile(this.path, this.typeName)
    return html`<umb-code-editor
      label=${this.label ?? 'Code'}
      .language=${this.language}
      .code=${this.code}
      ?readonly=${this.readonly}
      @loaded=${() => this.#mark()}
      @input=${this.#input}></umb-code-editor>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    umb-code-editor {
      --editor-height: var(--crombolo-code-height, calc(100dvh - 220px));
    }
  `
}

customElements.define('crombolo-type-file-editor', CromboloTypeFileEditorElement)
