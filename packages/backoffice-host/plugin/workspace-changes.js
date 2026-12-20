/**
 * The Changes panel (stories 677, 678, 679): a workspace's changes listed on the left, each
 * with where it is, *Changed*, *Made here* or *Removed*, and *Changed in Main* where Main
 * changed it since; the one chosen on the right, with *Update from Main* where that applies,
 * *Copy to workspace…* and *Undo change*, and a card per field or block of lines it changed,
 * Main's and mine side by side or combined. *Update from Main* asks, where it must, in the
 * update view in the right's place. Opened from the workspace switch, headed
 * "<workspace> · Changes". While the workspace waits for approval (story 668), its banner
 * is under the heading. Once it was sent (story 667), the list is filtered by All, Rejected,
 * Accepted and Not marked, each row with its workflow, its mark and *Changed since*, and the
 * one chosen has its mark's box: who, in which workflow, when, the note and *Back to the
 * request*. Story 675: each page's count of comments, which opens the page beside them.
 * docs/workspaces.md.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { commentCount } from './comments-model.js'
import { commentsApi, commentsState } from './comments-state.js'
import { pageDialog } from './dialog-styles.js'
import {
  CHANGED_IN_MAIN,
  chooseSideBySide,
  sideBySide,
  UPDATE_LABEL,
  undoRows,
  workspacesApi,
} from './workspace-client.js'
import { COPY_LABEL, copyChange } from './workspace-copy.js'
import {
  filterPills,
  inFilter,
  MARKED_WORDS as M,
  markBox,
  reviewedRows,
} from './workspace-marked.js'
import { readOnlyBanner, readOnlyBannerStyles } from './workspace-request.js'
import { backToRequest } from './workspace-review-bar.js'
import { UNDO_LABEL, undoChange } from './workspace-undo.js'
import { beginUpdate, cardStyles, viewToggle } from './workspace-update.js'
import { showWorkspace } from './workspaces-state.js'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export class CromboloWorkspaceChanges extends LitElement {
  static properties = {
    workspace: { attribute: false },
    asker: { attribute: false },
    /** The item to show first, `{ page }` or `{ path }`, and whether to update it at once. */
    start: { attribute: false },
    _rows: { state: true },
    _at: { state: true },
    _diff: { state: true },
    _asking: { state: true },
    _side: { state: true },
    _said: { state: true },
    _readOnly: { state: true },
    _sent: { state: true },
    _loaded: { state: true },
    _reviewed: { state: true },
    _show: { state: true },
    _talk: { state: true },
  }

  constructor() {
    super()
    this._rows = []
    this._side = sideBySide()
    this._said = ''
    this._readOnly = false
    this._loaded = false
    this._reviewed = false
    this._show = ''
    this._talk = {}
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load(this.start?.item).then(() => {
      if (this.start?.update) this.#update()
    })
  }

  async #load(keep) {
    const key = this.workspace.key
    const [{ items }, files, marks, talk] = await Promise.all([
      workspacesApi.changes(key),
      workspacesApi.files(key).catch(() => ({ changes: [] })),
      workspacesApi.marks(key).catch(() => ({ readOnly: false })),
      commentsApi('GET', '/counts', undefined, key).catch(() => ({ pages: {} })),
    ])
    this._talk = talk?.pages ?? {}
    this._rows = reviewedRows(undoRows(items, files.changes ?? []), marks.review ?? null)
    this._reviewed = Boolean(marks.review)
    this._readOnly = marks.readOnly === true
    this._sent = marks.sent === true
    this._loaded = true
    const shown = this.#shown()
    const at = shown.find((r) => same(r.item, keep ?? this._at?.item)) ?? shown[0]
    await this.#pick(at)
  }

  async #pick(row) {
    this._at = row
    this._asking = undefined
    this._said = ''
    this._diff = undefined
    if (!row) return
    try {
      const diff = await workspacesApi.changeDiff(this.workspace.key, row.item)
      if (same(this._at?.item, row.item)) this._diff = diff
    } catch (error) {
      this._said = error.message
    }
  }

  async #update() {
    const row = this._at
    if (!row) return
    this._said = ''
    try {
      const begun = await beginUpdate(this.workspace.key, row.item)
      if (begun.diff) this._asking = begun.diff
      else await this.#load(row.item)
    } catch (error) {
      this._said = error.message
    }
  }

  async #copy() {
    const row = this._at
    this._said = ''
    try {
      if (await copyChange(this.asker, this.workspace, row, { back: () => {} })) await this.#load()
    } catch (error) {
      this._said = error.message
    }
  }

  async #undo() {
    const row = this._at
    this._said = ''
    try {
      if (await undoChange(this.asker, this.workspace.key, row)) {
        this._at = undefined
        await this.#load()
      }
    } catch (error) {
      this._said = error.message
    }
  }

  /** Story 675: how many comments a changed page has here. */
  #talkOf(row) {
    return row.item?.page ? (this._talk[row.item.page] ?? 0) : 0
  }

  /** Story 675: the page opened, with its comments beside it. */
  async #openTalk(row) {
    this.closest('dialog')?.close()
    await commentsState.openPage(row.item.page, this.workspace.key)
  }

  /** The rows the chosen filter holds. */
  #shown() {
    return this._rows.filter((row) => inFilter(row, this._show))
  }

  #filter(id) {
    this._show = id
    const shown = this.#shown()
    if (!shown.some((row) => same(row.item, this._at?.item))) this.#pick(shown[0])
  }

  /** Story 667: back to the request the marks were made in. */
  async #back() {
    if (this.workspace.reviewing) {
      const answer = await workspacesApi.request(this.workspace.key).catch(() => undefined)
      this.closest('dialog')?.close()
      if (answer?.request?.key) await backToRequest(answer.request.key)
      return
    }
    this.closest('dialog')?.close()
    showWorkspace(this.workspace.key, 'request')
  }

  #filters() {
    if (!this._reviewed) return nothing
    return html`<div class="filters" role="group" aria-label="Show">
      ${filterPills(this._rows, this._show).map(
        (pill) => html`<button
          type="button"
          class="pill"
          aria-pressed=${pill.on ? 'true' : 'false'}
          @click=${() => this.#filter(pill.id)}
        >${pill.label} <span class="count">${pill.count}</span></button>`,
      )}
    </div>`
  }

  #list() {
    if (this._loaded && this._rows.length === 0)
      return html`<p class="empty">Nothing changed. It's as Main has it.</p>`
    const shown = this.#shown()
    if (this._loaded && shown.length === 0) return html`<p class="empty">${M.none}</p>`
    return shown.map(
      (row) => html`<button
        type="button"
        class="entry"
        aria-current=${same(row.item, this._at?.item) ? 'true' : 'false'}
        @click=${() => this.#pick(row)}
      >
        <span class="line"><strong>${row.name}</strong>${this._reviewed ? markShape(row.mark) : html`<span class="state">${row.stateLabel}</span>`}</span>
        <span class="line"><span>${[row.where, row.workflow].filter(Boolean).join(' · ')}</span>${row.changedInMain ? html`<span class="main">${CHANGED_IN_MAIN}</span>` : nothing}${this.#talkOf(row) ? html`<span>${commentCount(this.#talkOf(row))}</span>` : nothing}</span>
        ${row.since ? html`<span><uui-tag look="secondary">${M.changedSince}</uui-tag></span>` : nothing}
      </button>`,
    )
  }

  #chosen() {
    const row = this._at
    if (!row) return nothing
    if (this._asking)
      return html`<crombolo-update-view
        .workspaceKey=${this.workspace.key}
        .item=${row.item}
        .name=${row.name}
        .diff=${this._asking}
        @crombolo-updated=${() => this.#load(row.item)}
        @crombolo-cancel=${() => {
          this._asking = undefined
        }}
      ></crombolo-update-view>`
    return html`<div class="head">
        <div class="title">
          <h1>${row.name}</h1>
          <span class="where">${[row.where, row.stateLabel].filter(Boolean).join(' · ')}</span>
        </div>
        <div class="actions">
          ${
            this.#talkOf(row)
              ? html`<uui-button look="secondary" label=${commentCount(this.#talkOf(row))} @click=${() => this.#openTalk(row)}>${commentCount(this.#talkOf(row))}</uui-button>`
              : nothing
          }
          ${
            row.changedInMain
              ? html`<uui-button look="secondary" label=${UPDATE_LABEL} ?disabled=${this._readOnly} @click=${() => this.#update()}>${UPDATE_LABEL}</uui-button>`
              : nothing
          }
          <uui-button look="secondary" label=${COPY_LABEL} @click=${() => this.#copy()}>${COPY_LABEL}</uui-button>
          <uui-button look="secondary" label=${UNDO_LABEL} ?disabled=${this._readOnly} @click=${() => this.#undo()}>${UNDO_LABEL}</uui-button>
        </div>
      </div>
      ${this._reviewed ? this.#box(row) : nothing}
      ${this._said ? html`<p class="said" role="alert">${this._said}</p>` : nothing}
      <div class="view">
        ${viewToggle(this._side, (side) => {
          this._side = side
          chooseSideBySide(side)
        })}
      </div>
      <crombolo-change-cards
        .cards=${this._diff?.cards ?? []}
        ?side=${this._side}
        ?code=${this._diff?.code === true}
      ></crombolo-change-cards>`
  }

  /** Story 667: the chosen change's mark. */
  #box(row) {
    const box = markBox(row)
    if (!box) return nothing
    if (box.mark !== 'rejected')
      return html`<span class="marked">
        <uui-tag look="secondary" color=${box.mark === 'accepted' ? 'positive' : 'default'}>${box.tag}</uui-tag>
        <span class="where">${box.line}</span>
        ${box.since ? html`<uui-tag look="secondary">${M.changedSince}</uui-tag>` : nothing}
      </span>`
    return html`<div class="rejected">
      <span class="marked">
        <uui-tag color="danger">${box.tag}</uui-tag>
        <span class="where">${box.line}</span>
        ${box.since ? html`<uui-tag look="secondary">${M.changedSince}</uui-tag>` : nothing}
      </span>
      ${box.note ? html`<p>${box.note}</p>` : nothing}
      <button type="button" class="link" @click=${() => this.#back()}>${M.back}</button>
    </div>`
  }

  render() {
    return html`${this._sent && !this.workspace.reviewing ? readOnlyBanner(this.workspace, () => this.closest('dialog')?.close()) : nothing}
      <div class="panel">
      <nav aria-label="Changes">${this.#filters()}${this.#list()}</nav>
      <main>${this.#chosen()}</main>
    </div>`
  }

  static styles = [
    cardStyles,
    readOnlyBannerStyles,
    css`
    :host {
      display: block;
      height: 100%;
      color: var(--uui-color-text, #2b1a13);
      font-size: 15px;
      line-height: 1.4;
    }
    .panel {
      display: flex;
      flex-wrap: wrap;
      min-height: 100%;
    }
    nav {
      flex: 1 1 280px;
      max-width: 340px;
      box-sizing: border-box;
      border-right: 1px solid var(--uui-color-border, #e5d5c8);
      padding: 12px 8px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .entry {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 2px;
      min-height: 56px;
      padding: 8px 12px;
      border: 0;
      border-left: 4px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .entry[aria-current='true'] {
      background: var(--uui-color-surface-emphasis, #f7ece4);
      border-left-color: var(--uui-color-selected, #a03d22);
    }
    .line {
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .line + .line,
    .state,
    .where {
      color: var(--uui-color-text-alt, #6b5247);
      font-size: 13px;
    }
    .main {
      color: #1d3f63;
      font-weight: 700;
    }
    .empty {
      margin: 12px;
      color: var(--uui-color-text-alt, #6b5247);
    }
    main {
      flex: 999 1 560px;
      min-width: 0;
      box-sizing: border-box;
      padding: 24px 32px 32px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .title {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    h1 {
      margin: 0;
      font-size: 28px;
    }
    .where {
      font-size: 15px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .view {
      align-self: flex-end;
    }
    .said {
      margin: 0;
      color: var(--uui-color-danger, #a03d22);
    }
    crombolo-update-view {
      margin: -24px -32px -32px;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 0 4px 8px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      padding: 0 12px;
      border: 1px solid var(--uui-color-border-standalone, #d9c8bb);
      border-radius: 999px;
      background: var(--uui-color-surface, #fff);
      color: inherit;
      font: inherit;
      font-size: 14px;
      cursor: pointer;
    }
    .pill[aria-pressed='true'] {
      background: var(--uui-color-selected, #a03d22);
      border-color: var(--uui-color-selected, #a03d22);
      color: var(--uui-color-selected-contrast, #fff);
      font-weight: 700;
    }
    .count {
      font-size: 12px;
    }
    .marked {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .rejected {
      border: 1px solid #e3b5b1;
      background: #fbeeed;
      border-radius: var(--uui-border-radius, 6px);
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .rejected p {
      margin: 0;
    }
    .link {
      align-self: flex-start;
      min-height: 44px;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
    .shape {
      flex: none;
    }
  `,
  ]
}

customElements.define('crombolo-workspace-changes', CromboloWorkspaceChanges)

/** Story 667: a row's mark, by shape as well as colour, as the trees draw it. */
function markShape(mark) {
  const label = mark === 'accepted' ? M.accepted : mark === 'rejected' ? M.rejected : M.notMarked
  if (mark === 'accepted')
    return html`<svg class="shape" width="18" height="18" viewBox="0 0 18 18" role="img" aria-label=${label}><circle cx="9" cy="9" r="9" fill="var(--uui-color-positive, #0f7a48)"></circle><path d="M5 9.5l2.6 2.6L13 6.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path></svg>`
  if (mark === 'rejected')
    return html`<svg class="shape" width="18" height="18" viewBox="0 0 18 18" role="img" aria-label=${label}><rect width="18" height="18" rx="4" fill="var(--uui-color-danger, #a3201d)"></rect><path d="M5.5 5.5l7 7M12.5 5.5l-7 7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"></path></svg>`
  return html`<svg class="shape" width="18" height="18" viewBox="0 0 18 18" role="img" aria-label=${label}><circle cx="9" cy="9" r="5" fill="none" stroke="var(--uui-color-text-alt, #8f3a20)" stroke-width="2"></circle></svg>`
}

/**
 * Opens the Changes panel of `workspace` (`{ key, name }`); `asker` asks for Undo and Copy.
 * `start` shows one item first, `{ item }`, and with `update`, begins updating it.
 */
export function changesPanel(workspace, asker, start = undefined) {
  const panel = document.createElement('crombolo-workspace-changes')
  panel.workspace = workspace
  panel.asker = asker
  panel.start = start
  return pageDialog(`${workspace.name} · Changes`, [panel], 'crombolo-changes-dialog')
}
