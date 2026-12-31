/**
 * Stories 784 and 1118: *In workspaces*, at the top of a page's, media item's or Library item's
 * screen: each workspace and change that changes it (`workspace-drafts-model.js`). Drawn by
 * `crombolo-screen-banner`.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { changesStyles } from './changes-styles.js'
import { tagged } from './release-parts.js'
import { switchWorkspace } from './workspace-choosing.js'
import { tabWorkspace, WORKSPACES_CHANGED } from './workspace-client.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'
import {
  DRAFT_ENTITY_TYPES,
  draftsOf,
  inWorkspaceRows,
  DRAFT_WORDS as W,
} from './workspace-drafts-model.js'
import { longMoment } from './workspace-go-live-model.js'
import { changeAddress } from './workspaces-state.js'

const READ_AGAIN = [WORKSPACE_CHOSEN, WORKSPACES_CHANGED]
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class CromboloInWorkspacesElement extends LitElement {
  static properties = {
    entityType: { attribute: false },
    unique: { attribute: false },
    _answer: { state: true },
  }

  #reread = () => this.#read()

  connectedCallback() {
    super.connectedCallback()
    for (const event of READ_AGAIN) window.addEventListener(event, this.#reread)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    for (const event of READ_AGAIN) window.removeEventListener(event, this.#reread)
  }

  willUpdate(changed) {
    if (!changed.has('unique') && !changed.has('entityType')) return
    this._answer = undefined
    this.#read()
  }

  async #read() {
    const item = String(this.unique ?? '')
    if (!DRAFT_ENTITY_TYPES.includes(this.entityType) || !KEY.test(item)) return
    const answer = await draftsOf(item)
    if (String(this.unique ?? '') === item) this._answer = answer ?? undefined
  }

  #open({ name, opens }) {
    if (!opens) return nothing
    const label = `${W.open}: ${name}`
    return opens.change
      ? html`<a href=${changeAddress(opens.change, this.unique)} aria-label=${label}>${W.open}</a>`
      : html`<button
          type="button"
          class="open"
          aria-label=${label}
          @click=${() => switchWorkspace(opens.workspace).catch(() => {})}
        >${W.open}</button>`
  }

  render() {
    const rows = inWorkspaceRows(this._answer, { here: tabWorkspace()?.key ?? null })
    if (rows.length === 0) return nothing
    return html`<section aria-labelledby="in-workspaces">
      <h2 id="in-workspaces">${W.title}</h2>
      <ul>
        ${rows.map(
          (row) => html`<li>
            <span class="words"><strong>${row.name}</strong><span class="quiet">${row.about}</span></span>
            ${row.tag ? tagged(row.tag) : nothing}
            ${row.time ? html`<time datetime=${row.time.iso} title=${longMoment(row.time.iso)}>${row.time.says}</time>` : nothing}
            ${this.#open(row)}
          </li>`,
        )}
      </ul>
    </section>`
  }

  static styles = [
    changesStyles,
    css`
      :host {
        display: block;
        max-width: none;
        padding: 0;
      }
      section {
        margin: 20px 20px 0;
      }
      .open {
        padding: 0;
        border: 0;
        background: none;
        color: var(--uui-color-interactive-emphasis);
        font: inherit;
        text-decoration: underline;
        cursor: pointer;
      }
    `,
  ]
}

if (!customElements.get('crombolo-in-workspaces'))
  customElements.define('crombolo-in-workspaces', CromboloInWorkspacesElement)
