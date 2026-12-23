/**
 * The full-size code editor the back office's code screens show (story 501), with a
 * refusal marked at its line. `crombolo-type-file-editor`.
 */
import '@umbraco-cms/backoffice/code-editor'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { openingFile } from './tsx-editors.js'
import { refusalMarker } from './type-tabs.js'

/** Story 645: each editor's links, by its model, which one provider reads for every editor. */
const linksOf = new WeakMap()
let linking

async function provideLinks(language) {
  if (linking) return linking
  linking = (async () => {
    const { monaco } = await import('@umbraco-cms/backoffice/external/monaco-editor')
    for (const id of new Set([language, 'typescript']))
      monaco.languages.registerLinkProvider(id, {
        provideLinks: (model) => ({ links: wordLinks(model, linksOf.get(model) ?? []) }),
      })
  })()
  return linking
}

/** Where each linked word sits in the code, as Monaco ranges. */
function wordLinks(model, links) {
  const out = []
  for (const link of links)
    for (const match of model.findMatches(link.text, false, false, true, '_$', false))
      out.push({ range: match.range, url: link.url })
  return out
}

export class CromboloTypeFileEditorElement extends UmbLitElement {
  static properties = {
    /** Story 645: words in the code that open another screen: `{ text, url }`. */
    links: { attribute: false },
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
    if (changed.has('links')) this.#link()
  }

  async #link() {
    const model = this.renderRoot
      .querySelector('umb-code-editor')
      ?.editor?.monacoEditor?.getModel?.()
    if (!model || !this.links?.length) return
    linksOf.set(model, this.links)
    await provideLinks(this.language)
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
      @loaded=${(event) => {
        // On Linux the last line's number is drawn dimmed, below contrast (story 275).
        event.target.editor?.monacoEditor?.updateOptions?.({ renderFinalNewline: 'on' })
        this.#mark()
        this.#link()
      }}
      @input=${this.#input}></umb-code-editor>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    umb-code-editor {
      height: var(--crombolo-code-height, auto);
      --editor-height: var(--crombolo-code-height, calc(100dvh - 220px));
    }
  `
}

customElements.define('crombolo-type-file-editor', CromboloTypeFileEditorElement)
