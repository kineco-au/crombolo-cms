/** *Edit* as the panel draws it (story 582): where the editor is, and what a click found elsewhere. */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { picker } from './developer-tools-components.js'

const lock = html`<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5 7V5a3 3 0 0 1 6 0v2" /></svg>`

const crumbs = (edit) => {
  const { path } = edit
  return html`<nav class="crumbs" aria-label="Breadcrumb">
    ${path.map(({ name, target }, index) =>
      index === path.length - 1
        ? html`<strong aria-current="true">${name}</strong>`
        : html`<button type="button" class="link" @click=${() => edit.show(target)}>${name}</button
            ><span aria-hidden="true">/</span>`,
    )}
  </nav>`
}

const offered = (edit) => {
  const { elsewhere } = edit
  if (!elsewhere) return nothing
  return html`<div class="offered" role="status">
    <span><strong>${elsewhere.name}</strong><br />From ${elsewhere.page}</span>
    <button type="button" class="fb" @click=${() => edit.show(elsewhere)}>
      Edit ${elsewhere.page}
    </button>
  </div>`
}

function render(state) {
  const { edit } = state
  return html`<div class="where">
      ${crumbs(edit)}
      ${edit.open?.readOnly ? html`<span class="k ro">${lock}Read-only</span>` : nothing}
      <button
        type="button"
        class="fb pick ${edit.picking ? 'on' : ''}"
        aria-pressed=${String(edit.picking)}
        @click=${() => state.pickFields()}
      >
        ${picker}Pick from page
      </button>
    </div>
    ${offered(edit)}`
}

export const editTool = { id: 'edit', label: 'Edit', render }
