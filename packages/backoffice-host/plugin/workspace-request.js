/**
 * Story 668: the views a workspace is sent for approval from and followed in, at Workspaces
 * (`?workspace=<key>&view=send|request`): sending, with who is asked, a note and when it
 * publishes, after the send is checked; and the request while it waits or once it is sent
 * back. Withdrawing asks first. Story 672: an administrator's *Publish without approval*
 * lists the workflows not yet approved and asks for a reason. The words and what is shown come
 * from `workspace-request-model.js`.
 */
import { css, html, nothing, svg } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { base as backOffice } from './api.js'
import { ask } from './ask.js'
import { hasTalk, TalkController, talkLink, talkStyles } from './comments-count.js'
import { actionButtons, actionElement } from './dialog-actions.js'
import { useDialogStyles } from './dialog-styles.js'
import { changeApproved } from './workspace-approved.js'
import { switchWorkspace } from './workspace-choosing.js'
import { publishReady } from './workspace-go-live.js'
import { GO_LIVE_WORDS } from './workspace-go-live-model.js'
import './callout.js'
import { LIVE_WORDS } from './workspace-bar-model.js'
import { agreedOf, colourOf, stillTicked, tabWorkspace, workspacesApi } from './workspace-client.js'
import { LOSS_WORDS, lossItem, lossRows } from './workspace-losses-model.js'
import './workspace-losing-pages.js'
import { personWhen } from './person.js'
import { readMarks } from './workspace-marks.js'
import {
  CHANGE_LABEL,
  HOLD_LABEL,
  MARK_TAGS,
  notApprovedRows,
  onlyToAccept,
  PUBLISH_LABEL,
  READ_ONLY_LINE,
  reasonTyped,
  refusalOf,
  requestModel,
  requestState,
  SEND_LABEL,
  SKIP_LABEL,
  SKIPPED_LABEL,
  sendBody,
  sendLabel,
  shownRequest,
  VIEW_REQUEST,
  WITHDRAW_LABEL,
  WITHOUT_APPROVAL_WORDS,
  whoIsAsked,
} from './workspace-request-model.js'
import { STAGE_BOX, standingModel } from './workspace-standing-model.js'
import { UNDO_LABEL, undoChange } from './workspace-undo.js'
import { showWorkspace, workspacesChanged } from './workspaces-state.js'

/** Story 666: where a marked item opens, a page or a file; none for another kind. */
const openHref = (row) =>
  row.kind === 'page'
    ? `${backOffice()}/section/content/workspace/document/edit/${row.key}`
    : row.kind === 'media'
      ? `${backOffice()}/section/media/workspace/media/edit/${row.key}`
      : undefined

/** Everything that shows where a workspace stands reads it again. */
const changed = () => {
  workspacesChanged()
  readMarks()
}

/** Takes a waiting request back once its sender says so; answers whether it was. */
export async function withdrawWorkspace(host, workspace) {
  const yes = await ask(host, {
    headline: `${WITHDRAW_LABEL} ${workspace.name}?`,
    confirmLabel: WITHDRAW_LABEL,
  })
  if (!yes) return false
  await workspacesApi.withdraw(workspace.key)
  changed()
  return true
}

/**
 * Story 672: *Publish without approval*, on the page: the workflows not yet approved, and a
 * reason, without which it stays disabled. Story 842: what nobody has accepted is ticked there too.
 * Resolves to `{ reason, accept }`, or undefined when cancelled.
 *
 * @param {any} request
 * @param {{ losses?: any[], read?: any, doc?: Document }} [more]
 */
export function askWithoutApproval(request, { losses = [], read, doc = document } = {}) {
  return new Promise((resolve) => {
    useDialogStyles()
    const words = WITHOUT_APPROVAL_WORDS
    const box = doc.createElement('dialog')
    box.className = 'crombolo-dialog crombolo-workspace-dialog crombolo-without-approval-dialog'
    box.setAttribute('aria-label', words.action)
    const layout = doc.createElement('uui-dialog-layout')
    layout.headline = words.action
    const heading = doc.createElement('h3')
    heading.id = 'crombolo-not-approved'
    heading.textContent = words.notApproved
    const list = doc.createElement('ul')
    list.className = 'rows'
    list.setAttribute('aria-labelledby', heading.id)
    for (const row of notApprovedRows(request)) {
      const item = doc.createElement('li')
      item.className = 'row'
      const name = doc.createElement('span')
      name.className = 'name'
      const strong = doc.createElement('strong')
      strong.textContent = row.name
      name.append(strong)
      if (row.detail) {
        const detail = doc.createElement('span')
        detail.className = 'hint'
        detail.textContent = row.detail
        name.append(detail)
      }
      const tag = doc.createElement('uui-tag')
      tag.setAttribute('look', 'secondary')
      if (row.color) tag.setAttribute('color', row.color)
      tag.textContent = row.state
      item.append(name, tag)
      list.append(item)
    }
    const label = doc.createElement('label')
    const span = doc.createElement('span')
    span.textContent = words.reason
    const reason = doc.createElement('textarea')
    reason.name = 'reason'
    reason.rows = 3
    reason.required = true
    label.append(span, reason)
    const accepted = new Set()
    const ready = () => Boolean(reasonTyped(reason.value)) && accepted.size === losses.length
    const enable = () => {
      go.disabled = !ready()
    }
    const toAccept = losses.length > 0 ? acceptList(doc, losses, read, accepted, enable) : []
    let answered = false
    const done = (said) => {
      if (answered) return
      answered = true
      box.close()
      box.remove()
      resolve(said)
    }
    const go = actionElement({
      kind: 'danger',
      label: words.action,
      disabled: true,
      onClick: () => {
        if (ready()) done({ reason: reasonTyped(reason.value), accept: [...accepted] })
      },
    })
    reason.addEventListener('input', enable)
    const cancel = actionElement({
      kind: 'secondary',
      label: words.cancel,
      onClick: () => done(undefined),
    })
    layout.append(heading, list, ...toAccept, label, cancel, go)
    box.append(layout)
    box.addEventListener('cancel', () => done(undefined))
    doc.body.append(box)
    box.showModal()
    reason.focus()
  })
}

/** What is left to accept, each ticked, for a dialog: its heading and its list. */
function acceptList(doc, losses, read, accepted, changed) {
  const heading = doc.createElement('h3')
  heading.id = 'crombolo-to-accept'
  heading.textContent = LOSS_WORDS.toAccept
  const list = doc.createElement('ul')
  list.className = 'rows to-accept'
  list.setAttribute('aria-labelledby', heading.id)
  for (const [at, loss] of lossRows(losses).entries()) {
    const item = doc.createElement('li')
    item.className = 'row tick'
    const box = doc.createElement('input')
    box.type = 'checkbox'
    box.id = `crombolo-accept-${at}`
    box.addEventListener('change', () => {
      const agreed = loss.accept ?? loss.id
      if (box.checked) accepted.add(agreed)
      else accepted.delete(agreed)
      changed()
    })
    const name = doc.createElement('span')
    name.className = 'name'
    const label = doc.createElement('label')
    label.htmlFor = box.id
    const strong = doc.createElement('strong')
    strong.textContent = loss.title
    label.append(strong)
    const pages = doc.createElement('crombolo-losing-pages')
    pages.loss = loss
    pages.read = read
    pages.apart = true
    name.append(label, pages)
    item.append(box, name)
    list.append(item)
  }
  return [heading, list]
}

/**
 * Why it can't be changed, with *View request*, a status line for the top of a screen in a
 * workspace waiting for approval, or approved and not merged.
 */
export const readOnlyBanner = (workspace, before = () => {}, line = READ_ONLY_LINE) =>
  html`<div class="sent" role="status">
    <span>${line}</span>
    ${
      // Story 788: one with a time may have no request.
      line === GO_LIVE_WORDS.readOnly
        ? nothing
        : html`<button
            type="button"
            @click=${() => {
              before()
              showWorkspace(workspace.key, 'request')
            }}
          >${VIEW_REQUEST}</button>`
    }
  </div>`

export const readOnlyBannerStyles = css`
  .sent {
    background: var(--uui-color-warning, #fbe7b8);
    color: var(--uui-color-warning-contrast, #3d2c00);
    padding: 6px 20px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 16px;
    min-height: 44px;
    box-sizing: border-box;
  }
  .sent button {
    display: inline-flex;
    align-items: center;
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
`

export class CromboloWorkspaceRequestElement extends UmbLitElement {
  static properties = {
    workspace: { attribute: false },
    mode: { type: String },
    _asked: { state: true },
    _skip: { state: true },
    _losses: { state: true },
    _asksSender: { state: true },
    _accepted: { state: true },
    _refusal: { state: true },
    _when: { state: true },
    _at: { state: true },
    _answer: { state: true },
    _said: { state: true },
    _busy: { state: true },
    _loaded: { state: true },
  }

  #note = ''

  constructor() {
    super()
    this._when = 'approved'
    this._at = ''
    this._skip = []
    this._losses = []
    this._asksSender = false
    this._accepted = new Set()
    this._said = ''
    this._busy = false
    this._loaded = false
    new TalkController(this, () => this.workspace?.key)
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
  }

  willUpdate(changed) {
    if ((changed.has('mode') || changed.has('workspace')) && this.hasUpdated) this.#load()
  }

  async #load() {
    this._said = ''
    this._loaded = false
    this._skip = []
    this._losses = []
    this._accepted = new Set()
    if (this.mode === 'send') await this.#check()
    else
      this._answer = await workspacesApi
        .request(this.workspace.key)
        .catch((error) => ({ error: error.message }))
    this._loaded = true
  }

  /** The send asked first, nothing sent: who it goes to, or what to settle. */
  async #check() {
    const { note: _note, ...asked } = sendBody({
      when: this._when,
      at: this._at,
      skip: this._skip,
    })
    try {
      const checked = await workspacesApi.send(this.workspace.key, { check: true, ...asked })
      this._refusal = undefined
      this.#checked(checked)
    } catch (error) {
      this.#checked(error.body)
      this._refusal = onlyToAccept(error) ? undefined : refusalOf(error)
    }
  }

  /** Story 842: who is asked, what is to accept, and whether that is asked of the sender. */
  #checked(answer) {
    if (Array.isArray(answer?.workflows)) this._asked = whoIsAsked(answer.workflows, this._skip)
    if (!Array.isArray(answer?.toAccept)) return
    const was = { plan: { toAccept: this._losses ?? [] }, accepted: this._accepted }
    this._losses = answer.toAccept
    this._asksSender = answer.asksSender === true
    this._accepted = stillTicked(was, answer)
  }

  #accept(id, on) {
    const accepted = new Set(this._accepted)
    if (on) accepted.add(id)
    else accepted.delete(id)
    this._accepted = accepted
  }

  /** Story 671: a workflow's *Skip this approval* ticked or not, and the send checked again. */
  #toggleSkip(alias, on) {
    this._skip = on ? [...this._skip, alias] : this._skip.filter((a) => a !== alias)
    this.#check()
  }

  async #send() {
    this._busy = true
    this._said = ''
    try {
      const sent = await workspacesApi.send(
        this.workspace.key,
        sendBody({
          note: this.#note,
          when: this._when,
          at: this._at,
          skip: this._skip,
          accept: this._asksSender ? agreedOf({ toAccept: this._losses }, this._accepted) : [],
        }),
      )
      changed()
      // Every workflow skipped, it merged at once.
      showWorkspace(this.workspace.key, sent?.state === 'published' ? undefined : 'request')
    } catch (error) {
      this.#checked(error.body)
      this._refusal = onlyToAccept(error) ? undefined : refusalOf(error)
    } finally {
      this._busy = false
    }
  }

  async #withdraw() {
    this._said = ''
    try {
      if (await withdrawWorkspace(this, this.workspace)) showWorkspace(this.workspace.key)
    } catch (error) {
      this._said = error.message
    }
  }

  /** Story 787: an approved workspace published by hand. */
  async #publish() {
    this._said = ''
    this._busy = true
    try {
      await publishReady(this.workspace)
      showWorkspace(this.workspace.key)
    } catch (error) {
      await this.#load()
      this._said = error.message
    } finally {
      this._busy = false
    }
  }

  /** Story 787: opened to change, once the person says so. */
  async #change() {
    this._said = ''
    try {
      if (await changeApproved(this, this.workspace)) showWorkspace(this.workspace.key)
    } catch (error) {
      this._said = error.message
    }
  }

  /** Story 672: an administrator publishes it without approval, once they say why. */
  async #withoutApproval(request) {
    this._said = ''
    const losses = await workspacesApi.askWithoutApproval(this.workspace.key).then(
      () => [],
      (error) => (onlyToAccept(error) ? error.body.toAccept : []),
    )
    const asked = await askWithoutApproval(request, {
      losses,
      read: workspacesApi.losing(this.workspace.key),
    })
    if (!asked) return
    const { reason, accept } = asked
    try {
      await workspacesApi.publishWithoutApproval(this.workspace.key, reason, accept)
      if (tabWorkspace()?.key === this.workspace.key)
        await switchWorkspace(null, { force: true, reopen: false }).catch(() => {})
      changed()
      showWorkspace(this.workspace.key)
    } catch (error) {
      const refusal = refusalOf(error)
      this._said = [refusal.says, ...refusal.items].join(' ')
    }
  }

  /** Story 667: a rejected item put back as Main has it (story 677). */
  async #undo(row) {
    this._said = ''
    try {
      if (await undoChange(this, this.workspace.key, { name: row.name, item: { page: row.key } }))
        changed()
    } catch (error) {
      this._said = error.message
    }
  }

  #dot() {
    return html`<span class="dot" style=${`background:${colourOf(this.workspace.key)}`}></span>`
  }

  #back() {
    return html`<button type="button" class="link back" @click=${() => showWorkspace(this.workspace.key)}>
      ← ${this.workspace.name}
    </button>`
  }

  #sending() {
    const refusal = this._refusal
    const left = this._asksSender
      ? this._losses.filter((loss) => !this._accepted.has(loss.id)).length
      : 0
    const ready =
      this._loaded && !refusal && !this._busy && left === 0 && (this._when !== 'time' || this._at)
    return html`<section class="detail">
        ${this.#back()}
        <div class="head">${this.#dot()}<h2>${SEND_LABEL}</h2></div>
        ${
          refusal
            ? html`<div class="refusal" role="alert">
                <strong>${refusal.says}</strong>
                ${refusal.items.length > 0 ? html`<ul>${refusal.items.map((item) => html`<li>${item}</li>`)}</ul>` : nothing}
              </div>`
            : nothing
        }
        ${
          this._asked?.length > 0
            ? html`<div class="field">
                <h3 id="asked">Who is asked</h3>
                <ul class="rows" aria-labelledby="asked">
                  ${this._asked.map(
                    (row) =>
                      html`<li class="row">
                        <span class="name"><strong>${row.name}</strong><span class="hint">${row.covers}</span></span>
                        ${row.skipped ? html`<uui-tag look="secondary">${SKIPPED_LABEL}</uui-tag>` : nothing}
                        ${
                          row.maySkip
                            ? html`<label class="choice">
                                <input
                                  type="checkbox"
                                  .checked=${row.skipped}
                                  @change=${(event) => this.#toggleSkip(row.alias, event.currentTarget.checked)}
                                />
                                ${SKIP_LABEL}
                              </label>`
                            : nothing
                        }
                      </li>`,
                  )}
                </ul>
              </div>`
            : nothing
        }
        ${this.#toAccept()}
        <label class="field">
          <span class="label">Note</span>
          <textarea rows="3" @input=${(event) => {
            this.#note = event.currentTarget.value
          }}></textarea>
        </label>
        <fieldset class="field">
          <legend class="label">Go live</legend>
          <label class="choice">
            <input type="radio" name="when" .checked=${this._when === 'approved'} @change=${() => this.#pick('approved')} />
            When approved
          </label>
          <span class="choice">
            <label class="choice">
              <input type="radio" name="when" .checked=${this._when === 'time'} @change=${() => this.#pick('time')} />
              At a scheduled time
            </label>
            ${
              this._when === 'time'
                ? html`<input
                    type="datetime-local"
                    aria-label="Time"
                    .value=${this._at}
                    @change=${(event) => {
                      this._at = event.currentTarget.value
                      this.#check()
                    }}
                  />`
                : nothing
            }
          </span>
          <label class="choice">
            <input type="radio" name="when" .checked=${this._when === 'hold'} @change=${() => this.#pick('hold')} />
            ${HOLD_LABEL}
          </label>
        </fieldset>
      </section>
      ${actionButtons(
        { kind: 'secondary', label: 'Cancel', onClick: () => showWorkspace(this.workspace.key) },
        {
          kind: 'primary',
          label: sendLabel(this._asked),
          disabled: !ready,
          onClick: () => this.#send(),
        },
      )}`
  }

  /** Story 842: what it takes away: for an approver, or ticked here where nobody else is asked. */
  #toAccept() {
    if (this._losses.length === 0) return nothing
    const read = workspacesApi.losing(this.workspace.key)
    return html`<div class="field">
      <h3 id="accept">${this._asksSender ? LOSS_WORDS.toAccept : LOSS_WORDS.forApprover}</h3>
      <ul class="rows" aria-labelledby="accept">
        ${lossRows(this._losses).map((loss, at) => {
          const pages = html`<crombolo-losing-pages .loss=${loss} .read=${read}></crombolo-losing-pages>`
          return this._asksSender
            ? html`<li class="row tick">
                <input
                  id=${`accept-${at}`}
                  type="checkbox"
                  .checked=${this._accepted.has(loss.id)}
                  @change=${(event) => this.#accept(loss.id, event.currentTarget.checked)}
                />
                <span class="name"><label for=${`accept-${at}`}><strong>${loss.title}</strong></label>${pages}</span>
              </li>`
            : html`<li class="row"><span class="name"><strong>${loss.title}</strong>${pages}</span></li>`
        })}
      </ul>
    </div>`
  }

  #pick(when) {
    this._when = when
    this.#check()
  }

  #request() {
    if (!this._loaded) return nothing
    const request = shownRequest(this._answer)
    if (!request)
      return html`<section class="detail">
        ${this.#back()}
        ${this._answer?.error ? html`<p class="said" role="alert">${this._answer.error}</p>` : nothing}
      </section>`
    const shown = requestModel(request)
    const back = request.state === 'sent-back'
    return html`<section class=${request.standing ? 'detail wide' : 'detail'}>
        ${this.#back()}
        <div class="title">
          <div class="head">${this.#dot()}<h2>${shown.heading}</h2></div>
          <span class="hint">${back ? personWhen(shown.sentBack.by) : html`Sent by ${personWhen(shown.sent)}`}</span>
          ${
            request.state === 'approved'
              ? html`<crombolo-approved-workspace .workspace=${this.workspace}></crombolo-approved-workspace>`
              : nothing
          }
          ${shown.publishes ? html`<span>${shown.publishes}</span>` : nothing}
          ${back && shown.sentBack.note ? html`<p class="note">${shown.sentBack.note}</p>` : nothing}
        </div>
        ${
          // Story 793: open at the upgrade, the pages that go live with it now.
          request.nowLive?.length > 0
            ? html`<crombolo-callout
                kind="warning"
                headline=${LIVE_WORDS.nowLive(request.nowLive.length, this.workspace.name)}
              >${request.nowLive.join(' · ')}</crombolo-callout>`
            : nothing
        }
        ${request.standing ? this.#standing(request.standing, back) : this.#rows(shown)}
        ${this._said ? html`<p class="said" role="alert">${this._said}</p>` : nothing}
      </section>
      ${actionButtons(
        shown.mayPublishWithoutApproval && {
          kind: 'danger',
          label: WITHOUT_APPROVAL_WORDS.action,
          onClick: () => this.#withoutApproval(request),
        },
        request.state === 'approved' &&
          request.can?.reopen && {
            kind: 'secondary',
            label: CHANGE_LABEL,
            disabled: this._busy,
            onClick: () => this.#change(),
          },
        request.state === 'approved' &&
          request.can?.publish && {
            kind: 'primary',
            label: PUBLISH_LABEL,
            disabled: this._busy,
            onClick: () => this.#publish(),
          },
        shown.mayWithdraw && {
          kind: 'secondary',
          label: WITHDRAW_LABEL,
          onClick: () => this.#withdraw(),
        },
        back &&
          this.workspace.covered && {
            kind: 'primary',
            label: SEND_LABEL,
            onClick: () => showWorkspace(this.workspace.key, 'send'),
          },
      )}`
  }

  /**
   * Story 697: each workflow's stages as its graph, and its items by stage with each mark;
   * each item's count of comments, and once sent back, a rejected one's *Undo change*; then what no workflow covers.
   */
  #standing(standing, back) {
    const { sections, uncovered } = standingModel(standing)
    const { width, height } = STAGE_BOX
    const name = (row) =>
      openHref(row)
        ? html`<a href=${openHref(row)}><strong>${row.name}</strong></a>`
        : html`<strong>${row.name}</strong>`
    return html`${this.#taken(standing.toAccept ?? [], back)}
    ${sections.map(
      (section) =>
        html`<section class="flow" aria-label=${section.name}>
          <div class="flow-head">
            <h3>${section.name}</h3>
            <uui-tag look="secondary" color=${section.tag.color}>${section.tag.says}</uui-tag>
          </div>
          <div class="graph-scroll">
            <div class="graph" style=${`width:${section.graph.width}px;height:${section.graph.height}px`}>
              <svg width=${section.graph.width} height=${section.graph.height} aria-hidden="true">
                ${section.graph.arrows.map(
                  (arrow) =>
                    svg`<g class=${arrow.approved ? 'arrow approved' : 'arrow'}><path d=${arrow.path}></path><path d=${arrow.head}></path></g>`,
                )}
              </svg>
              ${section.graph.boxes.map(
                (box) =>
                  html`<div
                    class=${`stage ${box.state}`}
                    style=${`left:${box.x}px;top:${box.y}px;width:${width}px;height:${height}px`}
                  >
                    <strong>${box.name}</strong>
                    ${box.line ? html`<span class="small">${box.line}</span>` : nothing}
                  </div>`,
              )}
            </div>
          </div>
          ${
            section.rows.length > 0
              ? html`<div class="table-scroll"><table>
                  <thead>
                    <tr><th>Item</th>${section.columns.map((column) => html`<th>${column}</th>`)}</tr>
                  </thead>
                  <tbody>
                    ${section.rows.map(
                      (row) =>
                        html`<tr>
                            <td>${name(row)}${row.where ? html`<div class="hint small">${row.where}</div>` : nothing}</td>
                            ${row.cells.map(
                              (cell) =>
                                html`<td>
                                  <span class=${`cell ${cell.says}`}>${cell.words}</span>
                                  ${cell.by ? html`<div class="hint small by">${personWhen(cell.by)}</div>` : nothing}
                                </td>`,
                            )}
                          </tr>
                          ${this.#rejection(row, back, section.columns.length + 1)}`,
                    )}
                  </tbody>
                </table></div>`
              : nothing
          }
        </section>`,
    )}
    ${
      uncovered.length > 0
        ? html`<section class="flow" aria-label="Under no workflow">
            <div class="flow-head"><h3>Under no workflow</h3></div>
            <table>
              <tbody>
                ${uncovered.map(
                  (row) =>
                    html`<tr><td>${name(row)}${row.where ? html`<div class="hint small">${row.where}</div>` : nothing}</td></tr>`,
                )}
              </tbody>
            </table>
          </section>`
        : nothing
    }`
  }

  /** What is said of an item under its row, with *Undo change* where it was rejected and sent back. */
  #rejection(row, back, columns) {
    const talk = talkLink(row)
    const undo = back && row.rejected && (row.kind === 'page' || row.kind === 'media')
    if (talk === nothing && !undo) return nothing
    return html`<tr class="rejection">
      <td colspan=${columns}>
        <div class=${row.rejected ? 'talk-row rejected' : 'talk-row'}>
          ${talk}
          ${undo ? html`<uui-button look="outline" compact label=${UNDO_LABEL} @click=${() => this.#undo(row)}></uui-button>` : nothing}
        </div>
      </td>
    </tr>`
  }

  /** Story 842: what it takes away, who accepted or rejected each, and once sent back, *Undo change*. */
  #taken(losses, back) {
    if (losses.length === 0) return nothing
    const read = workspacesApi.losing(this.workspace.key)
    return html`<section class="flow" aria-label=${LOSS_WORDS.toAccept}>
      <div class="flow-head"><h3>${LOSS_WORDS.toAccept}</h3></div>
      <ul class="taken">
        ${lossRows(losses).map((loss) => {
          const by = loss.rejectedBy || loss.acceptedBy
          const tag = loss.rejectedBy
            ? MARK_TAGS.rejected
            : loss.acceptedBy
              ? MARK_TAGS.accepted
              : { says: loss.was || LOSS_WORDS.notYet, color: loss.was ? 'warning' : 'default' }
          return html`<li class="row">
            <span class="name">
              <strong>${loss.title}</strong>
              <crombolo-losing-pages .loss=${loss} .read=${read}></crombolo-losing-pages>
            </span>
            <span class="said-of">
              ${talkLink(lossItem(loss))}
              ${by && !(loss.rejectedBy && hasTalk(lossItem(loss))) ? html`<span class="hint">${personWhen(by)}</span>` : nothing}
              <uui-tag look="secondary" color=${tag.color}>${tag.says}</uui-tag>
              ${
                back && loss.rejectedBy && loss.undo
                  ? html`<uui-button look="outline" compact label=${UNDO_LABEL} @click=${() => this.#undoLoss(loss.undo)}></uui-button>`
                  : nothing
              }
            </span>
          </li>`
        })}
      </ul>
    </section>`
  }

  /** Story 842: every change to the type, the languages or the file it comes from put back. */
  async #undoLoss({ name, page, path }) {
    this._said = ''
    try {
      const item = page ? { page } : { path }
      if (await undoChange(this, this.workspace.key, { name, item, every: true })) {
        changed()
        await this.#load()
      }
    } catch (error) {
      this._said = error.message
    }
  }

  /** The list before story 697, for a request read without where it stands. */
  #rows(shown) {
    return html`${
      shown.marked.length > 0
        ? html`<ul class="rows">
                ${shown.marked.map(
                  (row) =>
                    html`<li class="row">
                      <span class="name"><strong>${row.name}</strong></span>
                      ${talkLink(row)}
                      <uui-tag look="secondary" color=${row.tag.color}>${row.tag.says}</uui-tag>
                      ${
                        row.rejected && (row.kind === 'page' || row.kind === 'media')
                          ? html`<button type="button" class="link" @click=${() => this.#undo(row)}>${UNDO_LABEL}</button>`
                          : nothing
                      }
                      ${openHref(row) ? html`<a href=${openHref(row)}>Open</a>` : nothing}
                    </li>`,
                )}
              </ul>`
        : nothing
    }
        <ul class="rows">
          ${shown.rows.map(
            (row) =>
              html`<li class="row">
                <span class="name"><strong>${row.name}</strong>${row.detail || row.by ? html`<span class="hint">${row.detail || personWhen(row.by)}</span>` : nothing}</span>
                ${row.state ? html`<uui-tag look="secondary" color=${row.color}>${row.state}</uui-tag>` : nothing}
              </li>`,
          )}
        </ul>`
  }

  render() {
    return html`<umb-body-layout>
      ${this.mode === 'send' ? this.#sending() : this.#request()}
    </umb-body-layout>`
  }

  static styles = [
    readOnlyBannerStyles,
    talkStyles,
    css`
      :host {
        display: block;
        height: 100%;
      }
      .detail {
        box-sizing: border-box;
        padding: var(--uui-size-layout-1) var(--uui-size-layout-2);
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-5);
        max-width: 720px;
      }
      .head {
        display: flex;
        align-items: center;
        gap: var(--uui-size-space-3);
      }
      .dot {
        flex: none;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        border: 1px solid var(--uui-color-border-emphasis, var(--uui-color-border));
        box-sizing: border-box;
      }
      h2 {
        margin: 0;
        font-size: var(--uui-type-h4-size);
      }
      h3,
      .label {
        margin: 0;
        font: inherit;
        font-weight: 700;
      }
      .title {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-1);
      }
      .note {
        margin: var(--uui-size-space-2) 0 0;
      }
      .hint {
        color: var(--uui-color-text-alt);
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-2);
        margin: 0;
        padding: 0;
        border: 0;
      }
      textarea,
      input[type='datetime-local'] {
        box-sizing: border-box;
        font: inherit;
        padding: var(--uui-size-space-2) var(--uui-size-space-3);
        border: 1px solid var(--uui-color-border-standalone, var(--uui-color-border));
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-surface);
        color: inherit;
      }
      textarea {
        width: 100%;
        resize: vertical;
      }
      .choice {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--uui-size-space-3);
        min-height: 36px;
      }
      .rows {
        list-style: none;
        margin: 0;
        padding: 0;
        border: 1px solid var(--uui-color-border);
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-surface);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--uui-size-space-2) var(--uui-size-space-5);
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        min-height: 44px;
        box-sizing: border-box;
      }
      .row + .row {
        border-top: 1px solid var(--uui-color-border);
      }
      .name {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .tick {
        flex-wrap: nowrap;
        align-items: flex-start;
        justify-content: flex-start;
      }
      .tick input {
        flex: none;
        margin-top: 3px;
      }
      .taken {
        list-style: none;
        margin: 0;
        padding: 0;
        border-top: 1px solid var(--uui-color-border);
      }
      .taken .row {
        padding: var(--uui-size-space-3) var(--uui-size-space-5);
      }
      .said-of {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--uui-size-space-3);
      }
      .refusal {
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        border: 1px solid var(--uui-color-danger-standalone, var(--uui-color-border));
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-surface);
      }
      .refusal ul {
        margin: var(--uui-size-space-2) 0 0;
        padding-left: var(--uui-size-space-5);
      }
      .said {
        margin: 0;
        color: var(--uui-color-danger);
      }
      .detail.wide {
        max-width: 960px;
      }
      .flow {
        border: 1px solid var(--uui-color-border);
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-surface);
        padding: var(--uui-size-space-5) 0 var(--uui-size-space-2);
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-4);
      }
      .flow-head {
        padding: 0 var(--uui-size-space-5);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--uui-size-space-2);
      }
      .graph-scroll,
      .table-scroll {
        overflow-x: auto;
      }
      .graph-scroll {
        padding: 0 var(--uui-size-space-5);
      }
      .graph {
        position: relative;
      }
      .graph svg {
        position: absolute;
        left: 0;
        top: 0;
        overflow: visible;
      }
      .arrow path {
        fill: none;
        stroke: var(--uui-color-border-emphasis, var(--uui-color-border));
        stroke-width: 2;
      }
      .arrow.approved path {
        stroke: var(--uui-color-positive);
      }
      .stage {
        position: absolute;
        box-sizing: border-box;
        border: 2px solid var(--uui-color-border-emphasis, var(--uui-color-border));
        border-radius: var(--uui-border-radius);
        padding: var(--uui-size-space-2) var(--uui-size-space-3);
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 2px;
        overflow: hidden;
        background: var(--uui-color-surface);
      }
      .stage strong,
      .stage span {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .stage.approved {
        border-color: var(--uui-color-positive);
        background: color-mix(in srgb, var(--uui-color-positive) 12%, var(--uui-color-surface));
      }
      .stage.waiting {
        border-color: var(--uui-color-warning);
        background: color-mix(in srgb, var(--uui-color-warning) 18%, var(--uui-color-surface));
      }
      .stage.to-come {
        border-style: dashed;
        background: var(--uui-color-surface-alt);
        color: var(--uui-color-text-alt);
      }
      .stage.sent-back {
        border-color: var(--uui-color-danger);
        background: color-mix(in srgb, var(--uui-color-danger) 10%, var(--uui-color-surface));
      }
      .small {
        font-size: var(--uui-type-small-size, 12px);
      }
      table {
        width: 100%;
        border-collapse: collapse;
      }
      th,
      td {
        text-align: left;
        vertical-align: top;
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        border-top: 1px solid var(--uui-color-border);
      }
      th {
        color: var(--uui-color-text-alt);
        font-weight: 700;
      }
      .cell.accepted,
      .cell.passed {
        color: var(--uui-color-positive-standalone, var(--uui-color-positive));
        font-weight: 700;
      }
      .cell.rejected {
        color: var(--uui-color-danger-standalone, var(--uui-color-danger));
        font-weight: 700;
      }
      .cell.not-yet,
      .cell.to-come {
        color: var(--uui-color-text-alt);
      }
      .rejection td {
        border-top: 0;
        padding-top: 0;
      }
      .talk-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--uui-size-space-2) var(--uui-size-space-4);
      }
      .rejected {
        padding: var(--uui-size-space-2) var(--uui-size-space-3);
        border-radius: var(--uui-border-radius);
        background: color-mix(in srgb, var(--uui-color-danger) 8%, var(--uui-color-surface));
      }
      .link {
        border: none;
        background: none;
        padding: 0;
        font: inherit;
        color: var(--uui-color-interactive);
        text-decoration: underline;
        cursor: pointer;
        align-self: flex-start;
      }
    `,
  ]
}

if (!customElements.get('crombolo-workspace-request'))
  customElements.define('crombolo-workspace-request', CromboloWorkspaceRequestElement)

/**
 * Where the workspace a bar shows stands, `{ state, request }`: its request is read only
 * where it is sent, or covered and so may have been sent back.
 */
export async function requestOf(view) {
  if (!view || (!view.sent && !view.covered) || (view.goLive && !view.approvedAt))
    return { state: requestState(view, undefined) }
  const answer = await workspacesApi.request(view.key).catch(() => undefined)
  return { state: requestState(view, answer), request: answer?.request ?? undefined }
}
