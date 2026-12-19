/**
 * The Changes panel (stories 677, 678, 679): a workspace's changes listed on the left, each
 * with where it is, *Changed*, *Made here* or *Removed*, and *Changed in Main* where Main
 * changed it since; the one chosen on the right, with *Update from Main* where that applies,
 * *Copy to workspace…* and *Undo change*, and a card per field or block of lines it changed,
 * Main's and mine side by side or combined. *Update from Main* asks, where it must, in the
 * update view in the right's place. Opened from the workspace switch, headed
 * "<workspace> · Changes". While the workspace waits for approval (story 668), its banner
 * is under the heading. docs/workspaces.md.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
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
import { readOnlyBanner, readOnlyBannerStyles } from './workspace-request.js'
import { UNDO_LABEL, undoChange } from './workspace-undo.js'
import { beginUpdate, cardStyles, viewToggle } from './workspace-update.js'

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
  }

  constructor() {
    super()
    this._rows = []
    this._side = sideBySide()
    this._said = ''
    this._readOnly = false
    this._loaded = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load(this.start?.item).then(() => {
      if (this.start?.update) this.#update()
    })
  }

  async #load(keep) {
    const key = this.workspace.key
    const [{ items }, files, marks] = await Promise.all([
      workspacesApi.changes(key),
      workspacesApi.files(key).catch(() => ({ changes: [] })),
      workspacesApi.marks(key).catch(() => ({ readOnly: false })),
    ])
    this._rows = undoRows(items, files.changes ?? [])
    this._readOnly = marks.readOnly === true
    this._sent = marks.sent === true
    this._loaded = true
    const at = this._rows.find((r) => same(r.item, keep ?? this._at?.item)) ?? this._rows[0]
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

  #list() {
    if (this._loaded && this._rows.length === 0)
      return html`<p class="empty">Nothing changed. It's as Main has it.</p>`
    return this._rows.map(
      (row) => html`<button
        type="button"
        class="entry"
        aria-current=${same(row.item, this._at?.item) ? 'true' : 'false'}
        @click=${() => this.#pick(row)}
      >
        <span class="line"><strong>${row.name}</strong><span class="state">${row.stateLabel}</span></span>
        <span class="line"><span>${row.where}</span>${row.changedInMain ? html`<span class="main">${CHANGED_IN_MAIN}</span>` : nothing}</span>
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
            row.changedInMain
              ? html`<uui-button look="outline" label=${UPDATE_LABEL} ?disabled=${this._readOnly} @click=${() => this.#update()}>${UPDATE_LABEL}</uui-button>`
              : nothing
          }
          <uui-button look="outline" label=${COPY_LABEL} @click=${() => this.#copy()}>${COPY_LABEL}</uui-button>
          <uui-button look="outline" label=${UNDO_LABEL} ?disabled=${this._readOnly} @click=${() => this.#undo()}>${UNDO_LABEL}</uui-button>
        </div>
      </div>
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

  render() {
    return html`${this._sent ? readOnlyBanner(this.workspace, () => this.closest('dialog')?.close()) : nothing}
      <div class="panel">
      <nav aria-label="Changes">${this.#list()}</nav>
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
  `,
  ]
}

customElements.define('crombolo-workspace-changes', CromboloWorkspaceChanges)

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
