/** *Data* and *Head* for someone who edits pages (story 582): what the page says, by its fields' names. */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { headShown, valuesShown } from './page-tools-model.js'

export const field = (state, name, target) =>
  target === undefined
    ? name
    : html`<button type="button" class="link" @click=${() => state.openField(target)}>${name}</button>`

const list = (title, rows) =>
  rows.length > 0
    ? html`<h3 class="sec">${title}</h3>
        <div class="box" role="list" aria-label=${title}>${rows}</div>`
    : nothing

const valueRow = (state) => (row) =>
  html`<div class="li" role="listitem">
  <span>${row.page ? row.name : field(state, row.name, row.target)}</span>
  <span class="val ${row.muted ? 'mut' : ''}">${row.text}</span>
  <span class=${row.tag ? `src ${row.tag}` : 'src mut'}
    >${row.page ? field(state, row.page, row.target) : (row.source ?? nothing)}</span
  >
</div>`

function renderValues(state) {
  const { own, others } = valuesShown(state.report)
  return html`<div class="left">
    ${list(state.report.page.name, own.map(valueRow(state)))}
    ${list('From other pages', others.map(valueRow(state)))}
  </div>`
}

function renderHead(state) {
  const { missing, said } = headShown(state.report)
  return html`<div class="left">
    ${list(
      'Missing',
      missing.map(
        ({ label, target }) => html`<div class="li two" role="listitem">
          <span>${label}</span>
          <span class="src">${target === undefined ? nothing : field(state, 'Add', target)}</span>
        </div>`,
      ),
    )}
    ${list(
      'Search and sharing',
      said.map(
        ({ label, text, name, target }) => html`<div class="li" role="listitem">
          <span class="mut">${label}</span>
          <span class="val">${text}</span>
          <span class="src">${target === undefined ? nothing : field(state, name, target)}</span>
        </div>`,
      ),
    )}
  </div>`
}

export const valuesTool = { id: 'data', label: 'Data', render: renderValues }
export const sharingTool = { id: 'head', label: 'Head', render: renderHead }
