/** The developer tools' Logs (story 803): what the page and its actions wrote. */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { FILTERS, LEVELS, logsOf } from './developer-tools-logs-model.js'

const writer = ({ id, by }, state) =>
  by.key || by.post
    ? html`<button
        type="button"
        class="link"
        @click=${() => (by.post ? state.showPost(by.post) : state.selectLine(id, by.key))}
      >${by.name}</button>`
    : by.name

const row = (
  line,
  state,
) => html`<li class=${state.lineSelected(line.id, line.by.key) ? 'sel' : ''}>
  <span><span class="level ${line.level}">${LEVELS[line.level]}</span></span>
  <div>
    <div class=${line.withheld ? 'mut' : 'mono wrote'}>${line.text}</div>
    <div class="when">${line.at}${line.by.name ? html` · ${writer(line, state)}` : nothing}</div>
  </div>
</li>`

function render(state) {
  const { any, kept, of, lines } = logsOf(state, state)
  const none = html`<span class="mut">Nothing logged.</span>`
  if (!any) return none
  return html`<div class="left">
    <div class="row">
      ${FILTERS.map(
        ({ level, label }) => html`<button
          type="button"
          class="fb ${state.level === level ? 'on' : ''}"
          aria-pressed=${String(state.level === level)}
          @click=${() => state.showLevel(level)}
        >${label}</button>`,
      )}
      <button
        type="button"
        class="fb last switch"
        role="switch"
        aria-checked=${String(state.everything)}
        @click=${() => state.showEverything(!state.everything)}
      >
        <span class="sw"><i></i></span>Show everything
      </button>
    </div>
    ${of > kept ? html`<span class="mut">The newest ${kept} of ${of}</span>` : nothing}
    ${lines.length > 0 ? html`<ul class="box logged">${lines.map((line) => row(line, state))}</ul>` : none}
  </div>`
}

export const logsTool = { id: 'logs', label: 'Logs', render }
