/**
 * The Inbox's tree, on each side (story 547). This side: For you, Entries
 * to review and Changes to approve (every request still waiting for a decision or its time,
 * those waiting on the reader first and marked so, each opening its page's Workflow tab), then
 * each form with its count. The live side: the live site's Entries to review and each form's
 * entries, then the files it received (story 548). Each part only for who may open it (story 542).
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { approvalsTree, pendingForTree } from './approvals-tree-model.js'
import { approvalsHref } from './approvals-words.js'
import { entriesHref, entriesOverview } from './form-entries-client.js'
import { entriesTree } from './form-entries-words.js'
import { INBOX_CHANGED } from './inbox-count.js'
import { tellProblem } from './live-reads.js'
import { liveSiteState } from './live-site.js'
import { receivedHref } from './received-files-model.js'
import { currentSide } from './sides.js'
import { inFlight, waitingForMe } from './workflow-client.js'
import { pageLink } from './workflow-requests.js'

const PENDING = 'pending'

export default class CromboloApprovalsTreeElement extends UmbLitElement {
  static properties = {
    _items: { state: true },
    _entries: { state: true },
    _pages: { state: true },
    _closed: { state: true },
  }

  #side = currentSide()

  #follow = () => {
    if (location.pathname.includes('/section/inbox')) this.#load()
    else this.requestUpdate()
  }

  // The live side's tree reads another site, which this one's event says nothing of.
  #changed = () => {
    if (this.#side !== 'live') this.#load()
  }

  connectedCallback() {
    super.connectedCallback()
    this._closed = new Set()
    this.#side = currentSide()
    this.#load()
    window.addEventListener(INBOX_CHANGED, this.#changed)
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener(INBOX_CHANGED, this.#changed)
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  async #load() {
    if (this.#side === 'live') return this.#loadLive()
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

  async #loadLive() {
    this._pages = false
    this._items = []
    try {
      const overview = await entriesOverview('live')
      this._entries = entriesTree(overview)
      // A real call to the live site: the switcher's mark says what it found waiting.
      const known = liveSiteState.get()
      if (known) liveSiteState.set({ ...known, toReview: this._entries?.toReview ?? 0 })
    } catch (error) {
      this._entries = undefined
      if (error?.problem) tellProblem(this, error.problem)
    }
  }

  #active(href) {
    const target = new URL(href, location.href)
    return location.pathname === target.pathname && location.search === target.search
  }

  #link({ label, href, icon, badge }) {
    return html`<uui-menu-item label=${label} href=${href} ?active=${this.#active(href)}>
      <umb-icon slot="icon" name=${icon}></umb-icon>
      ${badge ? html`<uui-tag slot="badge" look="secondary">${badge}</uui-tag>` : nothing}
    </uui-menu-item>`
  }

  #toggle(id, open) {
    const closed = new Set(this._closed)
    if (open) closed.delete(id)
    else closed.add(id)
    this._closed = closed
  }

  render() {
    // Headed as Umbraco's sidebar menus are, Structure's among them.
    const header = html`<h3>Inbox</h3>`
    if (!this._items) return html`${header}<uui-loader></uui-loader>`
    const items = this._items
    const open = items.length > 0 && !this._closed.has(PENDING)
    const tree = approvalsTree(this.#side, {
      entries: this._entries,
      pages: this._pages,
      items,
      forYouHref: approvalsHref(),
      entriesHref: (query) => entriesHref(query, this.#side),
      receivedHref: receivedHref(),
    })
    return html`${header}<uui-menu-item-list>
      ${tree.top.map((link) => this.#link(link))}
      ${tree.pending ? this.#pending(items, open) : nothing}
    </uui-menu-item-list>
    ${tree.groups.map(
      (group) =>
        html`<h3>${group.heading}</h3>
          <uui-menu-item-list>${group.links.map((link) => this.#link(link))}</uui-menu-item-list>`,
    )}`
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
