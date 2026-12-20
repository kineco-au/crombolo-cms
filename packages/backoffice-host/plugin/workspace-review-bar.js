/**
 * Story 667, at the top of an item's screen (`crombolo-screen-banner`):
 *
 * - `crombolo-review-bar`, for an approver looking round a workspace waiting on them: the
 *   item's workflow and the tally, Accept, Reject and *Next*, a Note on a rejection, and
 *   *Back to the request*; an item of another workflow shows that workflow's state. Its
 *   marks are the request's own (`approvals/workspace/{key}/mark`).
 * - `crombolo-rejected-line`, for whoever works in it: a rejected item's mark, who made it in
 *   which workflow and when, the note, *Changed since*, and *Undo change*.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { inboxHref } from './inbox-model.js'
import { markWorkspaceItem, workspaceRequestInFull } from './workflow-client.js'
import { switchWorkspace } from './workspace-choosing.js'
import { tellWorkspacesChanged, workspacesApi } from './workspace-client.js'
import { itemPath, MARKED_WORDS as M, rejectionOf, reviewBar } from './workspace-marked.js'
import { marksNow, watchMarks } from './workspace-marks.js'
import { REVIEW_WORDS } from './workspace-review-model.js'
import { UNDO_LABEL, undoChange } from './workspace-undo.js'

const backOffice = () =>
  (document.querySelector('base')?.getAttribute('href') ?? '/umbraco/').replace(/\/$/, '')

/** Where the Inbox shows a workspace's request. */
export const requestHref = (requestKey) =>
  inboxHref(
    { kind: 'approval', show: 'you', page: 1, item: `workspace:${requestKey}` },
    'here',
    backOffice(),
  )

/** Opens an address in the back office, as one of its own links does. */
const go = (href) => history.pushState(null, '', href)

/** The request the tab's workspace waits on, as its approver decides it, read once for every screen. */
let held = { workspace: undefined, request: undefined, full: undefined }
let reading
const listeners = new Set()

async function readReview() {
  const { workspace, marks } = marksNow()
  if (!workspace || marks?.sent !== true) {
    held = { workspace: undefined, request: undefined, full: undefined }
    for (const listener of listeners) listener()
    return
  }
  reading ??= (async () => {
    try {
      const request = (await workspacesApi.request(workspace.key).catch(() => undefined))?.request
        ?.key
      const answer = request ? await workspaceRequestInFull(request) : undefined
      held = { workspace: workspace.key, request, full: answer?.ok ? answer : undefined }
    } finally {
      reading = undefined
      for (const listener of listeners) listener()
    }
  })()
  return reading
}

/** Whether the reader decides the request the tab's workspace waits on, so has the review bar. */
export const reviewingNow = () =>
  held.full?.state === 'waiting' && (held.full.groups ?? []).some((g) => g.mine)

/** Calls `listener` each time the request is read; answers how to stop. */
export const watchReview = (listener) => {
  listeners.add(listener)
  const stop = watchMarks(() => readReview())
  if (listeners.size === 1) readReview()
  return () => {
    listeners.delete(listener)
    stop()
  }
}

/** Story 667: the approver's own look round ends at their request, back in Main. */
export async function backToRequest(requestKey) {
  await switchWorkspace(null, { force: true, reopen: false }).catch(() => {})
  go(requestHref(requestKey))
}

export class CromboloReviewBarElement extends LitElement {
  static properties = {
    unique: { attribute: false },
    _bar: { state: true },
    _busy: { state: true },
    _said: { state: true },
  }

  #stop

  constructor() {
    super()
    this._busy = false
    this._said = ''
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = watchReview(() => this.#read())
    this.#read()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  willUpdate(changed) {
    if (changed.has('unique')) this.#read()
  }

  #read() {
    const bar = held.full ? reviewBar(held.full, this.unique) : undefined
    this._bar = bar
  }

  async #mark(mark, note = this._bar?.note ?? '') {
    const bar = this._bar
    if (!bar?.mine || !held.request) return
    this._busy = true
    this._said = ''
    const answer = await markWorkspaceItem(held.request, {
      item: bar.key,
      mark,
      workflow: bar.workflow.alias,
      ...(mark === 'rejected' ? { note } : {}),
    })
    this._busy = false
    if (!answer.ok) {
      this._said = answer.message ?? 'That did not work.'
      return
    }
    held = { ...held, full: answer }
    for (const listener of listeners) listener()
    tellWorkspacesChanged()
  }

  render() {
    const bar = this._bar
    if (!bar) return nothing
    const next = bar.next ? itemPath(bar.next.kind, bar.next.key) : undefined
    return html`<section class="bar" aria-label=${REVIEW_WORDS.heading}>
      <div class="line">
        <span class="what">
          <strong>${bar.workflow.name}</strong>
          <span class="hint">${bar.tally}</span>
        </span>
        ${
          bar.mine
            ? html`<span class="marks" role="group" aria-label=${bar.name}>
                ${bar.since ? html`<uui-tag look="secondary">${bar.since}</uui-tag><uui-tag look="secondary">${M.changedSince}</uui-tag>` : nothing}
                <uui-button
                  look=${bar.accepted ? 'primary' : 'outline'}
                  color=${bar.accepted ? 'positive' : 'default'}
                  label=${REVIEW_WORDS.accept}
                  aria-pressed=${bar.accepted ? 'true' : 'false'}
                  ?disabled=${this._busy}
                  @click=${() => this.#mark(bar.accepted ? null : 'accepted')}
                ></uui-button>
                <uui-button
                  look=${bar.rejected ? 'primary' : 'outline'}
                  color=${bar.rejected ? 'danger' : 'default'}
                  label=${REVIEW_WORDS.reject}
                  aria-pressed=${bar.rejected ? 'true' : 'false'}
                  ?disabled=${this._busy}
                  @click=${() => this.#mark(bar.rejected ? null : 'rejected')}
                ></uui-button>
              </span>`
            : bar.state
              ? html`<uui-tag look="secondary" color=${bar.state.color ?? 'default'}>${bar.state.says}</uui-tag>`
              : nothing
        }
        <span class="end">
          ${next ? html`<uui-button look="secondary" label=${`${M.next} ›`} href=${`${backOffice()}/${next}`}></uui-button>` : nothing}
          <uui-button look="secondary" label=${M.back} @click=${() => backToRequest(held.request)}></uui-button>
        </span>
      </div>
      ${
        bar.mine && bar.rejected
          ? html`<label class="note">
              ${REVIEW_WORDS.note}
              <input
                type="text"
                .value=${bar.note}
                ?disabled=${this._busy}
                @change=${(event) => this.#mark('rejected', event.currentTarget.value)}
              />
            </label>`
          : nothing
      }
      ${this._said ? html`<p class="said" role="alert">${this._said}</p>` : nothing}
    </section>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .bar {
      border-bottom: 1px solid var(--uui-color-border);
      border-left: 4px solid var(--uui-color-selected);
      background: var(--uui-color-surface);
      padding: 8px 20px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 20px;
      min-height: 44px;
    }
    .what {
      display: flex;
      flex-direction: column;
    }
    .hint {
      color: var(--uui-color-text-alt);
    }
    .marks,
    .end {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .end {
      margin-left: auto;
    }
    .note {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-weight: 700;
      max-width: 480px;
    }
    .note input {
      min-height: 36px;
      padding: 0 10px;
      border: 1px solid var(--uui-color-border-standalone);
      border-radius: var(--uui-border-radius);
      font: inherit;
      font-weight: 400;
    }
    .said {
      margin: 0;
      color: var(--uui-color-danger);
    }
  `
}

if (!customElements.get('crombolo-review-bar'))
  customElements.define('crombolo-review-bar', CromboloReviewBarElement)

export class CromboloRejectedLineElement extends LitElement {
  static properties = {
    unique: { attribute: false },
    _found: { state: true },
    _readOnly: { state: true },
    _said: { state: true },
  }

  #stop
  #workspace

  constructor() {
    super()
    this._said = ''
  }

  connectedCallback() {
    super.connectedCallback()
    const stops = [watchMarks(() => this.#read()), watchReview(() => this.#read())]
    this.#stop = () => {
      for (const stop of stops) stop()
    }
    this.#read()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  willUpdate(changed) {
    if (changed.has('unique')) this.#read()
  }

  #read() {
    const { workspace, marks } = marksNow()
    this.#workspace = workspace
    this._found = workspace && !reviewingNow() ? rejectionOf(marks?.review, this.unique) : undefined
    this._readOnly = marks?.readOnly === true || marks?.sent === true
  }

  async #undo() {
    const found = this._found
    this._said = ''
    try {
      const item = found.kind === 'page' || found.kind === 'media' ? { page: found.key } : undefined
      if (item && (await undoChange(this, this.#workspace.key, { name: found.name, item })))
        location.reload()
    } catch (error) {
      this._said = error.message
    }
  }

  render() {
    const found = this._found
    if (!found) return nothing
    return html`<section class="rejected" aria-label=${found.tag}>
      <span class="line">
        <uui-tag color="danger">${found.tag}</uui-tag>
        <span>${found.line}</span>
        ${found.since ? html`<uui-tag look="secondary">${M.changedSince}</uui-tag>` : nothing}
        <uui-button class="end" look="outline" compact label=${UNDO_LABEL} ?disabled=${this._readOnly} @click=${() => this.#undo()}></uui-button>
      </span>
      ${found.note ? html`<p>${found.note}</p>` : nothing}
      ${this._said ? html`<p class="said" role="alert">${this._said}</p>` : nothing}
    </section>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .rejected {
      background: #fbeeed;
      border-bottom: 1px solid #e3b5b1;
      padding: 6px 20px 10px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      min-height: 44px;
    }
    .end {
      margin-left: auto;
    }
    p {
      margin: 0;
    }
    .said {
      color: var(--uui-color-danger);
    }
  `
}

if (!customElements.get('crombolo-rejected-line'))
  customElements.define('crombolo-rejected-line', CromboloRejectedLineElement)
