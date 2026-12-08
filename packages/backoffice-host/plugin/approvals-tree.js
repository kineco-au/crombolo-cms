/**
 * The tree beside Approvals. Changes to approve: every request still waiting for a decision
 * or its time, those waiting on the reader first and marked so, each opening its page's
 * Workflow tab. Entries to review, and under Form entries each form with its count, and Sent
 * here when another site holds the entries (story 542). Each part only for who may open it.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { pendingForTree } from './approvals-tree-model.js'
import { approvalsHref, FOR_YOU } from './approvals-words.js'
import { entriesHref, entriesOverview } from './form-entries-client.js'
import { entriesTree } from './form-entries-words.js'
import { inFlight, waitingForMe } from './workflow-client.js'
import { pageLink } from './workflow-requests.js'

const PENDING = 'pending'
const SENT_HERE = 'sent-here'

const count = (n) => (n > 0 ? String(n) : '')

export default class CromboloApprovalsTreeElement extends UmbLitElement {
  static properties = {
    _items: { state: true },
    _entries: { state: true },
    _pages: { state: true },
    _closed: { state: true },
  }

  #follow = () => {
    if (location.pathname.includes('/section/approvals')) this.#load()
    else this.requestUpdate()
  }

  connectedCallback() {
    super.connectedCallback()
    this._closed = new Set()
    this.#load()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  async #load() {
    const overview = await entriesOverview().catch(() => undefined)
    // Without form entries the overview is refused, and the section is page approvals alone.
    this._pages = overview ? overview.pageApprovals === true : true
    this._entries = entriesTree(overview)
    if (!this._pages) {
      this._items = []
      return
    }
    const [pending, mine] = await Promise.all([
      inFlight().catch(() => undefined),
      waitingForMe().catch(() => undefined),
    ])
    this._items = pendingForTree(pending?.items, mine?.items)
  }

  #active(href) {
    const target = new URL(href, location.href)
    return location.pathname === target.pathname && location.search === target.search
  }

  #link(label, href, icon, badge = '') {
    return html`<uui-menu-item label=${label} href=${href} ?active=${this.#active(href)}>
      <umb-icon slot="icon" name=${icon}></umb-icon>
      ${badge ? html`<uui-tag slot="badge" look="secondary">${badge}</uui-tag>` : nothing}
    </uui-menu-item>`
  }

  #renderEntries() {
    const entries = this._entries
    if (!entries) return nothing
    const sentHere = entries.sentHere
    const hereOpen = !this._closed.has(SENT_HERE)
    return html`<h3>Form entries</h3>
      <uui-menu-item-list>
        ${
          entries.unavailable
            ? html`<p class="away">${entries.message}</p>`
            : entries.forms.map((form) =>
                this.#link(
                  form.name,
                  entriesHref({ form: form.key }),
                  'icon-notepad',
                  count(form.count),
                ),
              )
        }
        ${
          sentHere && sentHere.length > 0
            ? html`<uui-menu-item
                label="Sent here"
                has-children
                .showChildren=${hereOpen}
                @show-children=${() => this.#toggle(SENT_HERE, true)}
                @hide-children=${() => this.#toggle(SENT_HERE, false)}
                @click-label=${() => this.#toggle(SENT_HERE, !hereOpen)}>
                <umb-icon slot="icon" name="icon-folder"></umb-icon>
                ${sentHere.map((form) =>
                  this.#link(
                    form.name,
                    entriesHref({ form: form.key, here: 'true' }),
                    'icon-notepad',
                    count(form.count),
                  ),
                )}
              </uui-menu-item>`
            : nothing
        }
      </uui-menu-item-list>`
  }

  #toggle(id, open) {
    const closed = new Set(this._closed)
    if (open) closed.delete(id)
    else closed.add(id)
    this._closed = closed
  }

  render() {
    // Headed as Umbraco's sidebar menus are, Structure's among them.
    const header = html`<h3>Approvals</h3>`
    if (!this._items) return html`${header}<uui-loader></uui-loader>`
    const items = this._items
    const open = items.length > 0 && !this._closed.has(PENDING)
    const forYou =
      items.filter((request) => request.mine && request.state === 'waiting').length +
      (this._entries?.toReview ?? 0)
    return html`${header}<uui-menu-item-list>
      ${this.#link(FOR_YOU, approvalsHref(), 'icon-user', count(forYou))}
      ${
        this._entries
          ? this.#link(
              'Entries to review',
              entriesHref({ review: '1' }),
              'icon-inbox',
              count(this._entries.toReview),
            )
          : nothing
      }
      ${this._pages ? this.#pending(items, open) : nothing}
    </uui-menu-item-list>
    ${this.#renderEntries()}`
  }

  #pending(items, open) {
    return html`<uui-menu-item
        label="Changes to approve"
        .hasChildren=${items.length > 0}
        .showChildren=${open}
        @show-children=${() => this.#toggle(PENDING, true)}
        @hide-children=${() => this.#toggle(PENDING, false)}
        @click-label=${() => this.#toggle(PENDING, this._closed.has(PENDING))}
      >
        <umb-icon slot="icon" name="icon-folder"></umb-icon>
        ${items.map((request) => {
          const href = pageLink(request)
          const what = request.action === 'unpublish' ? 'taking it down' : 'publishing'
          return html`<uui-menu-item
            label=${request.nodeName}
            href=${href}
            ?active=${location.pathname === new URL(href, location.href).pathname}
            title=${`${request.mine ? 'Waiting for you. ' : ''}${request.workflow.name}: ${what}`}
          >
            <umb-icon
              slot="icon"
              name=${request.mine ? 'icon-inbox' : 'icon-document'}
              class=${request.mine ? 'mine' : ''}
            ></umb-icon>
          </uui-menu-item>`
        })}
      </uui-menu-item>`
  }

  static styles = css`
    umb-icon.mine {
      color: var(--uui-color-warning-standalone, var(--uui-color-warning));
    }
    .away {
      margin: 0;
      padding: var(--uui-size-2) var(--uui-size-8);
      color: var(--uui-color-text-alt);
      font-size: 13px;
    }
    h3 {
      display: flex;
      align-items: center;
      height: var(--umb-header-layout-height);
      margin: 0;
      padding: var(--uui-size-4) var(--uui-size-8);
      box-sizing: border-box;
      font-size: 14px;
    }
  `
}

customElements.define('crombolo-approvals-tree', CromboloApprovalsTreeElement)

export { CromboloApprovalsTreeElement as element }
