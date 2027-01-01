/**
 * Story 666: a workspace's request in the Inbox (`crombolo-workspace-review`): who sent it,
 * when and their note, *Look round its site*, each covering workflow with its stage and
 * state, the changes grouped under each with what happens to them and *Compare*, Accept and
 * Reject on the items of a workflow the reader decides, and Approve or Send back for the
 * whole of it. Story 849: Reject opens the Comments panel at the item, where why is said; each
 * item shows its count of comments. Any rejection holds Approve back, as the server does. The words and what is
 * shown come from `workspace-review-model.js`. Says `crombolo-decided` once decided.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { base as backOffice } from './api.js'
import { TalkController, talkLink, talkStyles } from './comments-count.js'
import { commentsState } from './comments-state.js'
import {
  approvalReturned,
  approveWorkspace,
  decideWorkspace,
  losingInRequest,
  markWorkspaceItem,
  workspaceRequestInFull,
} from './workflow-client.js'
import { switchWorkspace } from './workspace-choosing.js'
import { tabWorkspace, workspacesApi } from './workspace-client.js'
import './workspace-losing-pages.js'
import { personOf, personWhen } from './person.js'
import { lossItem } from './workspace-losses-model.js'
import { itemPath, MARKED_WORDS } from './workspace-marked.js'
import {
  closedHere,
  itemOf,
  lookFrom,
  markAfter,
  reviewModel,
  REVIEW_WORDS as W,
} from './workspace-review-model.js'
import { cardStyles } from './workspace-update.js'

/** A row, or something to accept, as what is said of it names it. */
const itemIn = (row) =>
  row.kind ? { kind: row.kind, key: row.key, name: row.name } : lossItem(row)

export class CromboloWorkspaceReview extends LitElement {
  static properties = {
    requestKey: { attribute: false },
    _full: { state: true },
    _said: { state: true },
    _busy: { state: true },
    _waits: { state: true },
    _hold: { state: true },
    _open: { state: true },
    _diffs: { state: true },
  }

  #key
  #note = ''

  constructor() {
    super()
    this._said = ''
    this._waits = ''
    this._busy = false
    this._hold = false
    this._open = new Set()
    this._diffs = new Map()
    new TalkController(this, () => this._full?.workspace.key)
  }

  willUpdate(changed) {
    if (!changed.has('requestKey') || this.requestKey === this.#key) return
    this.#key = this.requestKey
    this._full = undefined
    this._said = ''
    this._open = new Set()
    this._diffs = new Map()
    this._hold = false
    this._busy = false
    this._waits = ''
    this.#note = ''
    this.#load()
  }

  async #load() {
    const key = this.#key
    const answer = await workspaceRequestInFull(key)
    if (key !== this.#key) return
    if (!answer.ok) this._said = answer.message ?? 'This request could not be read.'
    else this._full = answer
    const ending = approvalReturned(key, this.#tells(key))
    if (ending) await this.#decided(key, ending, 'Approved')
  }

  /** An item marked in its workflow, or something to accept, in every one the reader decides. */
  async #mark(group, row, mark) {
    this._busy = true
    this._said = ''
    const answer = await markWorkspaceItem(this.#key, {
      item: group ? row.key : row.id,
      mark,
      ...(group ? { workflow: group.workflow.alias } : { accept: row.accept }),
    })
    this._busy = false
    if (!answer.ok) {
      this._said = answer.message ?? 'That did not work.'
      // Story 920: more may go with it than was shown.
      if (!group) await this.#load()
      return
    }
    this._full = answer
    if (mark === 'rejected') await commentsState.rejected(itemIn(row))
    else {
      commentsState.cancel()
      await commentsState.load()
    }
  }

  #decide(verb, said) {
    const key = this.#key
    const note = this.#note
    if (verb !== 'approve') return this.#decided(key, decideWorkspace(key, verb, { note }), said)
    const asked = {
      note,
      accept: reviewModel(this._full).agreed,
      ...(this._hold ? { hold: true } : {}),
    }
    return this.#decided(key, approveWorkspace(key, asked, this.#tells(key)), said)
  }

  /** Says a line of the request it is of, while that is the one shown. */
  #tells(key) {
    return (line) => {
      if (key === this.#key) this._waits = line
    }
  }

  async #decided(key, deciding, said) {
    this._busy = true
    this._said = ''
    const answer = await deciding
    // Another was opened while this one was published.
    if (key !== this.#key) return
    this._busy = false
    if (!answer.ok) {
      this._said = answer.message ?? 'That did not work.'
      await this.#load()
      return
    }
    this._full = answer
    if (closedHere(answer, tabWorkspace()))
      await switchWorkspace(null, { force: true, reopen: false }).catch(() => {})
    this.dispatchEvent(
      new CustomEvent('crombolo-decided', { detail: said, bubbles: true, composed: true }),
    )
  }

  /** Story 667: the workspace opened in this tab, read only, at the first item to decide. */
  async #look() {
    this._said = ''
    try {
      await switchWorkspace(this._full.workspace.key, { reopen: false })
      const first = lookFrom(this._full)
      history.pushState(
        null,
        '',
        `${backOffice()}/${first ? itemPath(first.kind, first.key) : 'section/content'}`,
      )
    } catch (error) {
      this._said = error.message
    }
  }

  async #compare(row) {
    const open = new Set(this._open)
    if (open.has(row.key)) open.delete(row.key)
    else open.add(row.key)
    this._open = open
    if (!open.has(row.key) || this._diffs.has(row.key)) return
    try {
      const diff = await workspacesApi.changeDiff(this._full.workspace.key, itemOf(row))
      this._diffs = new Map(this._diffs).set(row.key, diff)
    } catch (error) {
      this._diffs = new Map(this._diffs).set(row.key, { error: error.message })
    }
  }

  #marks(group, row, name, asks = true) {
    const press = (mark, label, on) => html`<button
      type="button"
      class=${mark === 'accepted' ? 'accept' : 'reject'}
      aria-pressed=${on ? 'true' : 'false'}
      ?disabled=${this._busy}
      @click=${() => this.#mark(group, row, markAfter(row, mark))}
    >${label}</button>`
    return html`<span class="marks" role="group" aria-label=${name}>
      ${asks ? press('accepted', W.accept, row.accepted) : nothing}
      ${press('rejected', W.reject, row.rejected)}
    </span>`
  }

  /** Story 842: what it takes away, accepted or rejected by whoever decides any part of it. */
  #losses(shown) {
    if (shown.losses.length === 0) return nothing
    const mine = shown.waiting && this._full.groups.some((g) => g.mine)
    return html`<section class=${mine ? 'group mine' : 'group'} aria-label=${W.toAccept}>
      <div class="head"><strong>${W.toAccept}</strong></div>
      <ul>
        ${shown.losses.map(
          (row) => html`<li class="row">
            <div class="line loss">
              <span class="name">
                <strong>${row.title}</strong>
                <crombolo-losing-pages .loss=${row} .read=${losingInRequest(this.#key)}></crombolo-losing-pages>
              </span>
              ${row.was ? html`<uui-tag look="secondary" color="warning">${row.was}</uui-tag>` : nothing}
              ${
                row.rejectedBy && !row.rejected
                  ? html`<span class="hint">Rejected by ${personWhen(row.rejectedBy)}</span>`
                  : row.acceptedBy && !row.accepted && !row.rejected
                    ? html`<span class="hint">Accepted by ${personWhen(row.acceptedBy)}</span>`
                    : nothing
              }
              ${talkLink(itemIn(row))}
              ${mine ? this.#marks(undefined, row, row.title, row.asks) : nothing}
            </div>
          </li>`,
        )}
      </ul>
    </section>`
  }

  #row(group, row) {
    const open = this._open.has(row.key)
    const diff = this._diffs.get(row.key)
    return html`<li class="row">
      <div class="line">
        <span class="name">
          <strong>${row.name}</strong>
          ${row.where ? html`<span class="hint">${row.where}</span>` : nothing}
          ${
            row.goes?.loses
              ? html`<crombolo-losing-pages .loss=${row.goes} .read=${losingInRequest(this.#key)}></crombolo-losing-pages>`
              : nothing
          }
          ${
            row.since
              ? html`<span class="since"><uui-tag look="secondary">${row.since}</uui-tag><uui-tag look="secondary">${MARKED_WORDS.changedSince}</uui-tag></span>`
              : nothing
          }
        </span>
        ${talkLink(itemIn(row))}
        <span class="what">${row.what}</span>
        <button type="button" class="link" aria-expanded=${open ? 'true' : 'false'} @click=${() => this.#compare(row)}>
          ${W.compare}
        </button>
        ${
          group?.mine && this._full.state === 'waiting'
            ? this.#marks(group, row, row.name)
            : row.marked
              ? html`<span class="hint">${personOf(row.marked.by)}</span>
                  <uui-tag look="secondary" color=${row.marked.tag.color}>${row.marked.tag.says}</uui-tag>`
              : nothing
        }
      </div>
      ${
        open
          ? diff
            ? diff.error
              ? html`<p class="said" role="alert">${diff.error}</p>`
              : html`<crombolo-change-cards .cards=${diff.cards ?? []} ?side=${true} ?code=${diff.code === true}></crombolo-change-cards>`
            : html`<uui-loader></uui-loader>`
          : nothing
      }
    </li>`
  }

  render() {
    if (!this._full)
      return this._said
        ? html`<p class="said" role="alert">${this._said}</p>`
        : html`<uui-loader></uui-loader>`
    const shown = reviewModel(this._full)
    return html`<header>
        <div class="title">
          <small>${shown.heading}</small>
          <h2>${shown.title}</h2>
          <span class="hint">${personWhen(shown.sent)}</span>
          ${shown.note ? html`<p>${shown.note}</p>` : nothing}
        </div>
        ${
          shown.mayLook && shown.waiting
            ? html`<uui-button look="secondary" label=${W.look} @click=${() => this.#look()}></uui-button>`
            : nothing
        }
      </header>
      <ul class="cards">
        ${shown.cards.map(
          (card) => html`<li class=${card.mine ? 'card mine' : 'card'}>
            <strong>${card.name}</strong>
            ${card.detail || card.by ? html`<span class="hint">${card.detail || personWhen(card.by)}</span>` : nothing}
            ${card.tag?.says ? html`<span><uui-tag look=${card.mine ? 'primary' : 'secondary'} color=${card.tag.color ?? 'default'}>${card.tag.says}</uui-tag></span>` : nothing}
          </li>`,
        )}
      </ul>
      ${this.#losses(shown)}
      ${shown.groups.map(
        (
          group,
        ) => html`<section class=${group.mine ? 'group mine' : 'group'} aria-label=${group.name}>
          <div class="head">
            <strong>${group.name}</strong>
            ${group.tally ? html`<span>${group.tally}</span>` : nothing}
            ${group.tag?.says ? html`<uui-tag look="secondary" color=${group.tag.color ?? 'default'}>${group.tag.says}</uui-tag>` : nothing}
          </div>
          <ul>${group.items.map((row) => this.#row(group, row))}</ul>
        </section>`,
      )}
      ${
        shown.uncovered.length > 0
          ? html`<section class="group" aria-label=${W.none}>
              <div class="head"><strong>${W.none}</strong></div>
              <ul>${shown.uncovered.map((row) => this.#row(undefined, row))}</ul>
            </section>`
          : nothing
      }
      ${this._said ? html`<p class="said" role="alert">${this._said}</p>` : nothing}
      ${this._waits ? html`<p class="hint" role="status">${this._waits}</p>` : nothing}
      ${shown.mayApprove || shown.maySendBack ? this.#footer(shown) : nothing}`
  }

  #footer(shown) {
    return html`<footer>
      <uui-textarea
        label=${W.note}
        placeholder=${W.note}
        @input=${(event) => {
          this.#note = event.target.value
        }}></uui-textarea>
      ${shown.held ? html`<p class="hold">${shown.held}</p>` : nothing}
      ${
        shown.mayHold
          ? html`<label class="hold">
              <input
                type="checkbox"
                name="hold"
                .checked=${this._hold}
                ?disabled=${this._busy}
                @change=${(event) => {
                  this._hold = event.currentTarget.checked
                }}
              />
              ${W.hold}
            </label>`
          : nothing
      }
      ${
        shown.mayApprove
          ? html`<uui-button
              look=${shown.blocked ? 'secondary' : 'primary'}
              color="positive"
              label=${W.approve}
              ?disabled=${this._busy || shown.blocked}
              @click=${() => this.#decide('approve', 'Approved')}></uui-button>`
          : nothing
      }
      ${
        shown.maySendBack
          ? html`<uui-button
              look=${shown.rejects ? 'primary' : 'secondary'}
              color=${shown.rejects ? 'danger' : 'default'}
              label=${W.sendBack}
              ?disabled=${this._busy}
              @click=${() => this.#decide('send-back', 'Sent back')}></uui-button>`
          : nothing
      }
      <span class=${shown.rejects ? 'blocked rejects' : 'blocked'} role="status">${shown.blockedSays}</span>
    </footer>`
  }

  static styles = [
    cardStyles,
    talkStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-4);
        min-width: 0;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--uui-size-space-4);
      }
      .title {
        flex: 1 1 260px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      h2,
      p {
        margin: 0;
      }
      h2 {
        font-size: var(--uui-type-h4-size);
        line-height: 1.3;
      }
      .title p {
        margin-top: var(--uui-size-space-2);
      }
      .since {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      small,
      .hint,
      .what {
        color: var(--uui-color-text-alt);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: var(--uui-size-space-3);
      }
      .card {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-1);
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        border: 1px solid var(--uui-color-border);
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-surface);
      }
      .card.mine,
      .group.mine {
        border-color: var(--uui-color-current, var(--uui-color-selected));
      }
      .group {
        border: 1px solid var(--uui-color-border);
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-surface);
        overflow: hidden;
      }
      .group .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--uui-size-space-2) var(--uui-size-space-4);
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        background: var(--uui-color-surface-alt);
      }
      .row {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-3);
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        border-top: 1px solid var(--uui-color-divider);
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--uui-size-space-2) var(--uui-size-space-5);
      }
      .name {
        flex: 1 1 220px;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .what {
        flex: 0 0 100px;
      }
      .marks {
        display: flex;
        gap: var(--uui-size-space-2);
      }
      .marks button {
        min-height: 44px;
        padding: 0 var(--uui-size-space-5);
        border: 1px solid var(--uui-color-border);
        border-radius: 999px;
        background: var(--uui-color-surface);
        color: var(--uui-color-text);
        font: inherit;
        font-weight: 700;
        cursor: pointer;
      }
      .marks .accept[aria-pressed='true'] {
        border-color: var(--uui-color-positive);
        background: var(--uui-color-positive);
        color: var(--uui-color-positive-contrast);
      }
      .marks .reject[aria-pressed='true'] {
        border-color: var(--uui-color-danger);
        background: var(--uui-color-danger);
        color: var(--uui-color-danger-contrast);
      }
      .marks button:disabled {
        cursor: default;
        opacity: 0.7;
      }
      button:focus-visible,
      input:focus-visible {
        outline: 2px solid var(--uui-color-focus);
        outline-offset: 2px;
      }
      .link {
        min-height: 44px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--uui-color-interactive-emphasis);
        font: inherit;
        text-decoration: underline;
        cursor: pointer;
      }
      footer {
        position: sticky;
        bottom: 0;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--uui-size-space-3);
        margin-top: auto;
        padding: var(--uui-size-space-4) 0;
        background: var(--uui-color-surface);
        border-top: 1px solid var(--uui-color-divider);
      }
      uui-textarea {
        flex: 1 0 100%;
        --uui-textarea-min-height: 40px;
      }
      .hold {
        display: flex;
        flex: 1 0 100%;
        align-items: center;
        gap: var(--uui-size-space-3);
        margin: 0;
      }
      label.hold {
        min-height: 44px;
      }
      .loss {
        align-items: flex-start;
      }
      .loss .hint,
      .loss uui-tag {
        margin-top: 11px;
      }
      .blocked {
        min-width: 0;
        overflow-wrap: anywhere;
        font-weight: 700;
      }
      .rejects {
        color: var(--uui-color-danger-standalone);
      }
      .said {
        color: var(--uui-color-danger-standalone);
      }
    `,
  ]
}

if (!customElements.get('crombolo-workspace-review'))
  customElements.define('crombolo-workspace-review', CromboloWorkspaceReview)
