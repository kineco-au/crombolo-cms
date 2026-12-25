/** The developer tools' Head (story 807): what the page tells search engines and sharing sites. */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { headRows } from './developer-tools-head-model.js'
import { threwWords } from './developer-tools-model.js'
import { field } from './page-tools-data.js'

const mono = (text) => html`<span class="mono">${text}</span>`

const said = ({ text, mono: code, pairs, names, broken }) => {
  if (broken) return html`<span class="tag">Doesn’t parse</span> ${broken}`
  if (pairs) return pairs.map(([name, address]) => html`<div>${mono(name)} ${mono(address)}</div>`)
  if (names) return names.map((name, index) => html`${index > 0 ? ', ' : ''}${mono(name)}`)
  return code ? mono(text) : text
}

const wrote = (by) => {
  if (!by) return nothing
  return by.href
    ? html`<a href=${new URL(by.href, document.baseURI).href} target="_blank" rel="opener">${by.name}</a>`
    : by.name
}

const setBy = (state, row) =>
  row.field ? html`${field(state, row.field.name, row.field.target)} · ` : nothing

const line = (state) => (row) =>
  html`<li class="said"><span>${row.label}</span><span>${said(row)}</span><span>${setBy(state, row)}${wrote(row.by)}</span></li>`

function render(state) {
  const { report } = state
  const { missing, rows } = headRows(report)
  return html`<div class="left">
    ${
      missing.length > 0
        ? html`<h3 class="sec">Missing</h3>
          <ul class="box lines">
            ${missing.map((row) =>
              row.broken
                ? line(state)(row)
                : html`<li class="held">
                    ${row.label}${row.field ? field(state, 'Add', row.field.target) : nothing}
                  </li>`,
            )}
          </ul>`
        : nothing
    }
    ${
      rows.length > 0
        ? html`<h3 class="sec">In the head</h3>
          <ul class="box lines">
            ${rows.map(line(state))}
          </ul>`
        : nothing
    }
    ${report.head ? nothing : threwWords(report).map((words) => html`<div class="threw">${words}</div>`)}
  </div>`
}

export const headTool = { id: 'head', label: 'Head', render }
