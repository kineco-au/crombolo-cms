/**
 * The Inbox's first screen: For you, a row for each approval and form entry waiting on the
 * reader (story 595), then the list of requests (story 028): those pending, and those decided when asked
 * for, a page at a time. Each row opens the page's Workflow tab, where a request
 * is acted on. With no workflow set up and no request open, it says how many
 * changes wait instead.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import {
  asksFor,
  CREATE_WORKFLOW,
  designerHref,
  EDIT_WORKFLOWS,
  FOR_YOU,
  NO_WORKFLOWS,
  NOTHING_FOR_YOU,
  waitingLine,
} from './approvals-words.js'
import { commentSays } from './comments-model.js'
import { commentsState } from './comments-state.js'
import { entriesHref, entriesOverview } from './form-entries-client.js'
import { INBOX_CHANGED, readInbox } from './inbox-count.js'
import { approvalsActive, requestList } from './workflow-client.js'
import { describeWhen } from './workflow-time.js'

const STATE = {
  waiting: ['warning', 'Waiting'],
  scheduled: ['positive', 'Approved, waiting for its time'],
  approved: ['positive', 'Approved'],
  'sent-back': ['danger', 'Sent back'],
  withdrawn: ['default', 'Withdrawn'],
  superseded: ['default', 'Replaced by a direct publish'],
}

const pageHref = (key) => {
  const base = (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(
    /\/$/,
    '',
  )
  return `${base}/section/content/workspace/document/edit/${key}`
}

/** The page's Workflow tab: the editor's route is `edit/<key>/<variant>/view/<tab>`. */
export const pageLink = (item) => {
  return `${pageHref(item.nodeKey)}/${encodeURIComponent(item.variant ?? 'invariant')}/view/workflow`
}

/**
 * Navigates within the backoffice, as Umbraco's own code does, so the page
 * opens on its Workflow tab without reloading the app. A modified click still
 * opens a new tab.
 */
function openInBackoffice(event, href) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
  event.preventDefault()
  history.pushState(null, '', href)
}

/** Rows a page of the list holds. */
export const PAGE_SIZE = 25

/** What a list of requests is called, by what it includes. Pure. */
export const listHeadline = ({ pending, decided }) =>
  pending && decided ? 'Pending and decided' : decided ? 'Decided' : 'Pending'

class CromboloApprovalsListElement extends UmbLitElement {
  static properties = {
    _items: { state: true },
    _message: { state: true },
    _total: { state: true },
    _page: { state: true },
    _pending: { state: true },
    _decided: { state: true },
    _inactive: { state: true },
    _waiting: { state: true },
    _workflows: { state: true },
    _mayDesign: { state: true },
    _forYou: { state: true },
    _forYouPage: { state: true },
    _pageApprovals: { state: true },
  }

  connectedCallback() {
    super.connectedCallback()
    this._page = 1
    this._forYouPage = 1
    this._pending = true
    this._decided = false
    this.#load()
    window.addEventListener(INBOX_CHANGED, this.#changed)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener(INBOX_CHANGED, this.#changed)
  }

  #changed = () => this.#load()

  async #loadForYou() {
    const found = await readInbox((this._forYouPage - 1) * PAGE_SIZE, PAGE_SIZE)
    // The last of a page decided: the page before it.
    if (found && found.items.length === 0 && this._forYouPage > 1) {
      this._forYouPage = Math.max(1, Math.ceil(found.total / PAGE_SIZE))
      return this.#loadForYou()
    }
    this._forYou = found ?? this._forYou ?? { total: 0, items: [], unread: true }
  }

  async #load() {
    // Story 542: what waits on the reader first; someone with form
    // entries and not page approvals sees that alone.
    const overview = await entriesOverview().catch(() => undefined)
    this._pageApprovals = overview ? overview.pageApprovals === true : true
    await this.#loadForYou()
    if (!this._pageApprovals) return
    const include = { pending: this._pending, decided: this._decided }
    const [result, active] = await Promise.all([
      requestList(include, (this._page - 1) * PAGE_SIZE, PAGE_SIZE),
      approvalsActive(),
    ])
    this._inactive = active.ok && active.active !== true
    this._workflows = active.ok ? active.workflows : undefined
    this._mayDesign = active.ok && active.mayDesign === true
    if (this._inactive) {
      const waiting = await requestList({ pending: true, decided: false }, 0, 1)
      this._waiting = waiting.ok ? waiting.total : 0
    }
    if (!result.ok) {
      this._message = result.message
      return
    }
    this._message = undefined
    this._items = result.items
    this._total = result.total
  }

  #include(name, checked) {
    this[name] = checked
    this._page = 1
    this._items = undefined
    this.#load()
  }

  #filters() {
    return html`<div class="filters" role="group" aria-label="Show">
      <uui-checkbox
        label="Pending"
        ?checked=${this._pending}
        @change=${(e) => this.#include('_pending', e.target.checked)}
      ></uui-checkbox>
      <uui-checkbox
        label="Decided"
        ?checked=${this._decided}
        @change=${(e) => this.#include('_decided', e.target.checked)}
      ></uui-checkbox>
    </div>`
  }

  #pages() {
    const total = Math.ceil((this._total ?? 0) / PAGE_SIZE)
    if (total <= 1) return nothing
    return html`<uui-pagination
      .current=${this._page}
      .total=${total}
      @change=${(e) => {
        this._page = e.target.current
        this.#load()
      }}
    ></uui-pagination>`
  }

  #table() {
    if (!this._items) return html`<uui-loader></uui-loader>`
    if (this._items.length === 0)
      return html`<p>${
        this._pending || this._decided
          ? `No request is ${listHeadline({ pending: this._pending, decided: this._decided }).toLowerCase()}.`
          : 'Choose pending or decided requests to see them.'
      }</p>`
    return html`<uui-table>
      <uui-table-head>
        <uui-table-head-cell>Page</uui-table-head-cell>
        <uui-table-head-cell>Workflow</uui-table-head-cell>
        <uui-table-head-cell>Asked for</uui-table-head-cell>
        <uui-table-head-cell>When</uui-table-head-cell>
        <uui-table-head-cell>Where it stands</uui-table-head-cell>
        <uui-table-head-cell>Sent</uui-table-head-cell>
      </uui-table-head>
      ${this._items.map((item) => {
        const [color, label] = STATE[item.state] ?? ['default', item.state]
        const waiting = item.stages.filter((s) => s.state === 'waiting').map((s) => s.alias)
        const href = pageLink(item)
        return html`<uui-table-row class="row" @click=${(e) => openInBackoffice(e, href)}>
          <uui-table-cell><a href=${href} @click=${(e) => openInBackoffice(e, href)}>${item.nodeName}</a></uui-table-cell>
          <uui-table-cell>${item.workflow.name}</uui-table-cell>
          <uui-table-cell>${item.action === 'unpublish' ? 'Taking it down' : 'Publishing'}</uui-table-cell>
          <uui-table-cell>${describeWhen(item.action, item.schedule) || 'On approval'}</uui-table-cell>
          <uui-table-cell>
            <uui-tag color=${color}>${label}</uui-tag>
            ${waiting.length > 0 ? html`<small>at ${waiting.join(', ')}</small>` : nothing}
          </uui-table-cell>
          <uui-table-cell>${new Date(item.requestedAt).toLocaleString()}</uui-table-cell>
        </uui-table-row>`
      })}
    </uui-table>`
  }

  #noWorkflows() {
    if (this._workflows !== 0) return nothing
    return html`<p class="none">
      ${NO_WORKFLOWS}${
        this._mayDesign
          ? html`. <a href=${designerHref()} @click=${(e) => openInBackoffice(e, designerHref())}
              >${CREATE_WORKFLOW}</a
            >`
          : nothing
      }
    </p>`
  }

  #forYou() {
    const forYou = this._forYou
    if (!forYou) return html`<uui-box headline=${FOR_YOU}><uui-loader></uui-loader></uui-box>`
    if (forYou.unread)
      return html`<uui-box headline=${FOR_YOU} class="for-you">
        <p role="alert">What is waiting for you could not be read.</p>
      </uui-box>`
    if (forYou.items.length === 0)
      return html`<uui-box headline=${FOR_YOU} class="for-you"><p>${NOTHING_FOR_YOU}</p></uui-box>`
    const pages = Math.ceil(forYou.total / PAGE_SIZE)
    return html`<uui-box headline=${FOR_YOU} class="for-you">
      <ul>
        ${forYou.items.map((item) => this.#waiting(item))}
      </ul>
      ${
        pages > 1
          ? html`<uui-pagination
              .current=${this._forYouPage}
              .total=${pages}
              @change=${(e) => {
                this._forYouPage = e.target.current
                this.#loadForYou()
              }}
            ></uui-pagination>`
          : nothing
      }
    </uui-box>`
  }

  /** A mention or a reply: opens its page at the thread, in its workspace. */
  #comment(item) {
    const href = pageHref(item.page.key)
    const open = (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
      event.preventDefault()
      commentsState.openThread(item.thread).catch((error) => {
        this._message = error.message
      })
    }
    return html`<li>
      <a class="item" href=${`${href}?comments=${item.thread}`} @click=${open}>
        <span class="kind">Comment</span>
        <span class="what">
          <strong>${item.page.name}</strong>
          <span>${commentSays(item)}</span>
          ${item.workspace ? html`<small>${item.workspace.name}</small>` : nothing}
        </span>
        <span class="who">${item.by.name}</span>
        ${this.#time(item.at)}
      </a>
    </li>`
  }

  #time(at) {
    return html`<time datetime=${at}>${new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time>`
  }

  #waiting(item) {
    if (item.kind === 'comment') return this.#comment(item)
    const entry = item.kind === 'entry'
    const href = entry
      ? entriesHref({ review: '1' })
      : pageLink({ nodeKey: item.page.key, variant: item.page.variant })
    return html`<li>
      <a class="item" href=${href} @click=${(e) => openInBackoffice(e, href)}>
        <span class="kind">${entry ? 'Form entry' : 'Approval'}</span>
        <span class="what">
          <strong>${entry ? item.form.name : item.page.name}</strong>
          <span>${entry ? 'A new entry to review' : asksFor(item, describeWhen(item.action, item.schedule))}</span>
        </span>
        <span class="who">${entry ? 'Website' : item.sentBy.name}</span>
        ${this.#time(item.at)}
      </a>
    </li>`
  }

  render() {
    if (this._pageApprovals === false) return this.#forYou()
    return html`${this.#forYou()}${this.#requests()}`
  }

  #requests() {
    if (this._inactive)
      return html`<uui-box headline="Approvals">
        ${this.#noWorkflows()}
        ${this._waiting ? html`<p>${waitingLine(this._waiting)}</p>` : nothing}
      </uui-box>`
    const headline = listHeadline({ pending: this._pending, decided: this._decided })
    return html`${
      this._mayDesign && this._workflows > 0
        ? html`<p class="design">
            <a href=${designerHref()} @click=${(e) => openInBackoffice(e, designerHref())}
              >${EDIT_WORKFLOWS}</a
            >
          </p>`
        : nothing
    }
      <uui-box headline=${headline}>
      ${this.#noWorkflows()}
      ${this.#filters()}
      ${this._message ? html`<p role="alert">${this._message}</p>` : this.#table()}
      ${this.#pages()}
    </uui-box>`
  }

  static styles = css`
    :host { display: block; padding: var(--uui-size-layout-1); }
    small { margin-left: var(--uui-size-space-2); opacity: 0.8; }
    .filters { display: flex; gap: var(--uui-size-space-5); margin-bottom: var(--uui-size-space-4); }
    .row { cursor: pointer; }
    .none { margin-top: 0; }
    .design { margin: 0 0 var(--uui-size-space-4); text-align: right; }
    uui-pagination { display: block; margin-top: var(--uui-size-space-4); }
    .for-you { margin-bottom: var(--uui-size-layout-1); }
    .for-you p { margin: 0; }
    .what small { margin-left: 0; }
    .for-you ul { margin: 0; padding: 0; list-style: none; }
    .for-you li + li { border-top: 1px solid var(--uui-color-divider); }
    .item {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-2) var(--uui-size-space-5);
      padding: var(--uui-size-space-4) 0;
      color: inherit;
      text-decoration: none;
    }
    .item:hover strong { text-decoration: underline; }
    .kind { flex: 0 0 92px; }
    .what { flex: 1 1 240px; display: flex; flex-direction: column; }
    .who { flex: 0 0 150px; }
    .item time { flex: 0 0 160px; text-align: right; }
    .kind, .who, .item time { font-size: var(--uui-type-small-size); color: var(--uui-color-text-alt); }
  `
}

customElements.define('crombolo-approvals-list', CromboloApprovalsListElement)
