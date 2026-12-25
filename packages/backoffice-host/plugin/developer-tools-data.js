/**
 * The developer tools' Data (story 801): the values the page was given and where each came from,
 * or those of the block selected in the tree, and what else the page read.
 */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { dataShown } from './developer-tools-data-model.js'

const VALUE_CLASS = { text: '', code: 'mono', none: 'mut' }

const row = ({ name, text, kind, source, tag }) => html`<div class="li" role="listitem">
  <span class="mono">${name}</span>
  <span class="val"><span class=${VALUE_CLASS[kind]}>${text}</span></span>
  <span class=${tag ? `src ${tag}` : 'src mut'}>${source ?? nothing}</span>
</div>`

const list = (title, rows) =>
  rows.length > 0
    ? html`<h3 class="sec">${title}</h3>
        <div class="box" role="list" aria-label=${title}>${rows.map(row)}</div>`
    : nothing

const aliases = (all) =>
  all.map((alias, index) => html`${index > 0 ? ', ' : ''}<span class="mono">${alias}</span>`)

function render(state) {
  const { lists, words, render: read } = dataShown(state.report, state.selected)
  return html`<div class="left">
    ${lists.map(({ title, rows }) => list(title, rows))}
    ${
      read
        ? html`<h3 class="sec">This render</h3>
            <div class="box">
              <dl class="kv">
                ${read.map(
                  (one) => html`<dt>${one.name}</dt>
                    <dd>${one.aliases ? aliases(one.aliases) : one.text}</dd>`,
                )}
              </dl>
            </div>`
        : nothing
    }
    ${list('Dictionary', words)}
  </div>`
}

export const dataTool = { id: 'data', label: 'Data', render }
