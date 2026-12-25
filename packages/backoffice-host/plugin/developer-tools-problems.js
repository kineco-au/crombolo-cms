/** The developer tools' Problems (story 806): what is wrong with the page's code, in one list. */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { problemCount, problemsOf } from './developer-tools-problems-model.js'

const words = ({ text, code }) => (code ? html`<span class="mono">${text}</span>` : text)

const wrote = (by) =>
  by.href
    ? html`<a href=${new URL(by.href, document.baseURI).href} target="_blank" rel="opener">${by.name}</a>`
    : by.name

const line = (row, state) => {
  const { key, said, at, of, by } = row
  const under = [
    ...(at ? [html`<span class="mono">${at}</span>`] : []),
    ...(of ? [of] : []),
    ...(by ? [wrote(by)] : []),
  ]
  const selected = key !== undefined && key === state.selectedKey
  return html`<li
    class="found ${selected ? 'sel' : ''}"
    @click=${(event) => {
      if (key !== undefined && !event.target.closest('a')) state.select(key)
    }}
  >
    ${
      key === undefined
        ? html`<span>${said.map(words)}</span>`
        : html`<button type="button" aria-pressed=${String(selected)}>${said.map(words)}</button>`
    }
    ${
      under.length > 0
        ? html`<div class="mut">${under.map((part, index) => html`${index > 0 ? ' · ' : ''}${part}`)}</div>`
        : nothing
    }
  </li>`
}

function render(state) {
  const { threw, parts, none, note } = problemsOf(state.report, state.tree)
  return html`<div class="left">
    ${threw.map((said) => html`<div class="threw">${said}</div>`)}
    ${parts.map(
      ({ title, rows }) => html`<h3 class="sec">${title}</h3>
        <ul class="box lines">
          ${rows.map((row) => line(row, state))}
        </ul>`,
    )}
    ${none ? html`<p class="mut">No problems.</p>` : nothing}
    ${note ? html`<p class="mut" role="status">${note}</p>` : nothing}
  </div>`
}

export const problemsTool = { id: 'problems', label: 'Problems', count: problemCount, render }
