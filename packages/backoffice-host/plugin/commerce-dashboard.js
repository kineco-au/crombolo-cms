/**
 * Settings, Commerce (story 574): whether the shop answers and with which version,
 * the change notices it sends and when each last arrived, the hour's failures, the
 * pages holding a product or collection that is gone, and the products in use.
 * With no shop named, how to name one.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import {
  arrivalText,
  connectionLines,
  failuresText,
  itemName,
  pagesText,
  problemText,
  topicName,
  webhookState,
  when,
} from './commerce-dashboard-words.js'

const base = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

const api = () => `${base()}/crombolo/api/commerce`

const pageLink = (page) =>
  html`<a href=${`${base()}/section/content/workspace/document/edit/${page.key}`}>${page.name || 'Untitled page'}</a>`

async function call(path, init) {
  let response
  try {
    response = await fetch(`${api()}/${path}`, {
      credentials: 'include',
      headers: { accept: 'application/json' },
      ...init,
    })
  } catch {
    throw new Error('The site could not be reached.')
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || 'The shop is not answering.')
  return body
}

export default class CromboloCommerceDashboardElement extends UmbLitElement {
  static properties = {
    _status: { state: true },
    _references: { state: true },
    _notice: { state: true },
    _checking: { state: true },
    _subscribing: { state: true },
  }

  constructor() {
    super()
    this._status = null
    this._references = null
    this._notice = ''
    this._checking = false
    this._subscribing = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
  }

  async #load() {
    try {
      this._status = await call('status')
    } catch (error) {
      this._notice = error.message
      return
    }
    if (this._status.named) await this.#references(false)
  }

  async #references(fresh) {
    this._checking = true
    try {
      this._references = await call(`references${fresh ? '?fresh=true' : ''}`)
    } catch (error) {
      this._notice = error.message
    } finally {
      this._checking = false
    }
  }

  async #subscribe() {
    this._subscribing = true
    this._notice = ''
    try {
      await call('webhooks/subscribe', { method: 'POST' })
      this._status = await call('status')
    } catch (error) {
      this._notice = error.message
    } finally {
      this._subscribing = false
    }
  }

  render() {
    if (!this._status)
      return this._notice
        ? html`<uui-box><p class="danger">${this._notice}</p></uui-box>`
        : html`<uui-loader></uui-loader>`
    if (!this._status.named)
      return html`<uui-box headline="Commerce">
        <p>This site doesn't sell through a shop.</p>
        <p>To connect one, name it as <code>commerce</code> in the site's <code>crombolo.config.ts</code>.</p>
      </uui-box>`
    const status = this._status
    return html`
      ${this._notice ? html`<p class="danger" role="alert">${this._notice}</p>` : nothing}
      <uui-box headline=${status.platform}>
        ${connectionLines(status).map((line) => html`<p class=${line.tone}>${line.text}</p>`)}
        <p>${failuresText(status.failures)}</p>
      </uui-box>
      ${this.#renderWebhooks(status)} ${this.#renderReferences()}
    `
  }

  #renderWebhooks(status) {
    const hooks = status.webhooks ?? []
    return html`<uui-box headline=${`Changes from ${status.platform}`}>
      ${
        hooks.length === 0
          ? html`<p>None have arrived.</p>`
          : html`<uui-table>
              ${hooks.map(
                (hook) => html`<uui-table-row>
                  <uui-table-cell>${topicName(hook.topic)}</uui-table-cell>
                  <uui-table-cell class=${hook.subscribed === false ? 'warning' : ''}>${webhookState(hook)}</uui-table-cell>
                  <uui-table-cell>${arrivalText(hook)}</uui-table-cell>
                </uui-table-row>`,
              )}
            </uui-table>`
      }
      ${
        status.canSubscribe
          ? html`<uui-button
              look="secondary"
              label=${`Ask ${status.platform} to send its changes here`}
              .state=${this._subscribing ? 'waiting' : undefined}
              ?disabled=${this._subscribing}
              @click=${this.#subscribe}
            ></uui-button>`
          : nothing
      }
    </uui-box>`
  }

  #renderReferences() {
    const refs = this._references
    return html`<uui-box headline="Pages with missing products">
        <div slot="header-actions">
          <uui-button
            look="secondary"
            label="Check again"
            .state=${this._checking ? 'waiting' : undefined}
            ?disabled=${this._checking}
            @click=${() => this.#references(true)}
          ></uui-button>
        </div>
        ${
          !refs
            ? html`<uui-loader></uui-loader>`
            : refs.problems.length === 0
              ? html`<p>Every product and collection on a page is in the shop.</p>`
              : html`<uui-table>
                  ${refs.problems.map(
                    (p) => html`<uui-table-row>
                      <uui-table-cell>${pageLink(p.page)}</uui-table-cell>
                      <uui-table-cell>${itemName(p)}</uui-table-cell>
                      <uui-table-cell class="warning">${problemText(p.problem)}</uui-table-cell>
                    </uui-table-row>`,
                  )}
                </uui-table>`
        }
        ${refs ? html`<p class="quiet">Checked ${when(refs.checked)}</p>` : nothing}
      </uui-box>
      ${
        refs && refs.inUse.length > 0
          ? html`<uui-box headline="Products in use">
              <uui-table>
                ${refs.inUse.map(
                  (row) => html`<uui-table-row>
                    <uui-table-cell>${itemName(row)}</uui-table-cell>
                    <uui-table-cell>
                      <details>
                        <summary>${pagesText(row.pages.length)}</summary>
                        <ul>${row.pages.map((page) => html`<li>${pageLink(page)}</li>`)}</ul>
                      </details>
                    </uui-table-cell>
                  </uui-table-row>`,
                )}
              </uui-table>
            </uui-box>`
          : nothing
      }`
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-layout-1);
      padding: var(--uui-size-layout-1);
    }
    .positive {
      color: var(--uui-color-positive-standalone);
    }
    .warning {
      color: var(--uui-color-warning-standalone);
    }
    .danger {
      color: var(--uui-color-danger-standalone);
    }
    .quiet {
      color: var(--uui-color-text-alt);
    }
    ul {
      margin: var(--uui-size-space-2) 0 0;
      padding-left: var(--uui-size-space-5);
    }
  `
}

customElements.define('crombolo-commerce-dashboard', CromboloCommerceDashboardElement)
