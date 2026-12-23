/**
 * Components' list of forms, and the one opened from it in the code editor, by its file (story 747).
 */
import './form-editor.js'
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { ask } from './ask.js'
import { readOnlyWords } from './definition-tree-model.js'
import { formsTree } from './forms-client.js'
import { askNewForm } from './new-form.js'
import { deleteSiteForm, readSiteForm } from './site-forms-client.js'
import { askedOfForms, deletingWords, siteFormHref } from './site-forms-model.js'

export default class CromboloFormsOverviewElement extends UmbLitElement {
  static properties = {
    _forms: { state: true },
    /** The one open, by its file's path under `components/`. */
    _file: { state: true },
    _notice: { state: true },
    _because: { state: true },
  }

  #query

  #follow = () => {
    // The router keeps this element behind the page it goes to, whose address is not this list's.
    const asked = askedOfForms(location)
    if (!asked || location.search === this.#query) return
    this.#query = location.search
    this._file = asked.file
    if (asked.folder === undefined) return
    window.history.replaceState(null, '', location.pathname)
    this.#query = ''
    askNewForm(asked.folder)
  }

  #reload = () => this.#load()

  connectedCallback() {
    super.connectedCallback()
    this.#load()
    this.#follow()
    window.addEventListener('crombolo:definitions-changed', this.#reload)
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('crombolo:definitions-changed', this.#reload)
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  async #load() {
    try {
      const { items = [], readOnlyBecause } = await formsTree()
      this._forms = items
        .map((form) => ({ ...form, name: form.name ?? form.file }))
        .sort((a, b) => a.name.localeCompare(b.name))
      this._because = readOnlyBecause
    } catch (error) {
      this._forms = []
      this._notice = error.message
    }
  }

  async #remove(form) {
    const { usedBy = [] } = await readSiteForm(form.path)
    if (!(await ask(this, deletingWords(form, usedBy)))) return
    const result = await deleteSiteForm(form.path)
    this._notice = result.ok ? undefined : result.message
  }

  #open(form) {
    const to = new URL(siteFormHref(form.path), document.baseURI)
    window.history.pushState(null, '', to.pathname + to.search)
  }

  render() {
    if (this._file) return html`<crombolo-form-editor .path=${this._file}></crombolo-form-editor>`
    if (this._forms === undefined) return html`<div class="list"><uui-loader></uui-loader></div>`
    const readOnly = readOnlyWords('Forms', this._because)
    return html`<div class="list">
      ${readOnly ? html`<uui-box><p role="status">${readOnly}</p></uui-box>` : nothing}
      ${this._notice ? html`<uui-box><p role="status">${this._notice}</p></uui-box>` : nothing}
      ${this._because ? nothing : html`<uui-button class="create" color="default" look="outline" label="New form" @click=${() => askNewForm()}></uui-button>`}
      <uui-box headline="Forms">${this.#table()}</uui-box>
    </div>`
  }

  #table() {
    if (this._forms.length === 0) return html`<p>There are no forms yet.</p>`
    return html`<uui-table>
      <uui-table-head>
        <uui-table-head-cell>Name</uui-table-head-cell>
        <uui-table-head-cell>Alias</uui-table-head-cell>
        <uui-table-head-cell>Fields</uui-table-head-cell>
        <uui-table-head-cell></uui-table-head-cell>
      </uui-table-head>
      ${repeat(
        this._forms,
        (form) => form.path,
        (form) => html`<uui-table-row data-alias=${form.alias}>
          <uui-table-cell>${form.name}</uui-table-cell>
          <uui-table-cell><code>${form.alias}</code></uui-table-cell>
          <uui-table-cell>${form.fieldCount ?? ''}</uui-table-cell>
          <uui-table-cell>
            <uui-button look="secondary" label="Edit" @click=${() => this.#open(form)}></uui-button>
            ${this._because ? nothing : html`<uui-button look="secondary" color="danger" label="Delete" @click=${() => this.#remove(form)}></uui-button>`}
          </uui-table-cell>
        </uui-table-row>`,
      )}
    </uui-table>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    .list {
      padding: var(--uui-size-layout-1, 24px);
    }
    .create {
      margin-bottom: var(--uui-size-space-5, 18px);
    }
    p {
      max-width: 70ch;
      line-height: 1.5;
    }
    code {
      font-size: 0.9em;
    }
  `
}

customElements.define('crombolo-forms-overview', CromboloFormsOverviewElement)
