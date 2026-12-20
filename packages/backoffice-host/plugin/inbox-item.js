/**
 * The Inbox's chosen item (story 632): a request with what it changes, a form entry with its
 * answers, a comment with its thread, or a translation back for review with its pages (story
 * 600), and what the reader may do about it. Says
 * `crombolo-decided`, with what was done, once something is.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { workflowTabHref } from './approvals-words.js'
import { ask } from './ask.js'
import { partsOf, placeOf } from './comments-model.js'
import { commentsApi, commentsState } from './comments-state.js'
import { comparisonStyles, comparisonTables } from './comparison.js'
import { deleteEntry, entryFileUrl, entryInFull, setEntryState } from './form-entries-client.js'
import { entryShown } from './form-entries-words.js'
import { compareGroups } from './history-model.js'
import { markHandoverRead, markNotApprovedRead, readItem } from './inbox-client.js'
import { inboxChanged } from './inbox-count.js'
import {
  handoverSays,
  itemId,
  itemNamed,
  kindWord,
  stateTag,
  translationAbout,
} from './inbox-model.js'
import { decide } from './workflow-client.js'
import { describeWhen } from './workflow-time.js'
import { showWorkspace } from './workspaces-state.js'
import './workspace-review.js'

const when = (at) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export class CromboloInboxItemElement extends UmbLitElement {
  static properties = {
    item: { attribute: false },
    side: { attribute: false },
    manage: { type: Boolean },
    libraryName: { attribute: false },
    _full: { state: true },
    _message: { state: true },
    _busy: { state: true },
    _note: { state: true },
  }

  #id
  #reads = 0

  willUpdate(changed) {
    if (!changed.has('item')) return
    const id = this.item && (this.item.id ?? itemId(this.item))
    if (id === this.#id) return
    this.#id = id
    this._full = undefined
    this._message = undefined
    this._note = ''
    this.#load()
  }

  async #load() {
    const named = itemNamed(this.#id)
    // Story 666: a workspace's request reads and decides itself.
    if (!named || named.kind === 'workspace') return
    // Story 682: a workspace handed over is all in its row.
    if (named.kind === 'handover') {
      if (this.item?.kind === 'handover') this._full = { ...this.item }
      return
    }
    // Story 672: a publish without approval is all in its row too.
    if (named.kind === 'not-approved') {
      if (this.item?.kind === 'not-approved') this._full = { ...this.item }
      return
    }
    const read = ++this.#reads
    try {
      const full =
        named.kind === 'entry'
          ? await entryInFull(named.key, this.side)
          : await readItem(named.kind, named.key)
      if (read === this.#reads) this._full = { kind: named.kind, ...full }
    } catch (error) {
      if (read === this.#reads) this._message = error.message
    }
  }

  async #run(said, work) {
    this._busy = true
    this._message = undefined
    try {
      await work()
      this.dispatchEvent(new CustomEvent('crombolo-decided', { detail: said }))
    } catch (error) {
      this._message = error.message
    } finally {
      this._busy = false
    }
  }

  #decide(verb, said) {
    const { request, seen } = this._full
    return this.#run(said, async () => {
      const answer = await decide(request.key, verb, { comment: this._note, seen })
      if (answer.ok) return
      // Changed since it was opened: what it changes now is shown, with why it was refused.
      if (answer.changed) await this.#load()
      throw new Error(answer.message ?? 'That did not work.')
    })
  }

  async #remove(entry) {
    const sure = await ask(this, {
      headline: 'Delete this entry?',
      content: 'It cannot be undone.',
      confirmLabel: 'Delete',
    })
    if (sure) await this.#run('Deleted', () => deleteEntry(entry.id, this.side).then(inboxChanged))
  }

  render() {
    if (!this.#id) return nothing
    const named = itemNamed(this.#id)
    if (named?.kind === 'workspace')
      return html`${this.#backButton()}<crombolo-workspace-review .requestKey=${named.key}></crombolo-workspace-review>`
    return html`<uui-button
        id="back"
        look="secondary"
        compact
        label="Back to the list"
        @click=${() => this.dispatchEvent(new Event('crombolo-back'))}></uui-button>
      ${this._full ? this.#full() : this._message ? nothing : html`<uui-loader></uui-loader>`}
      ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
      ${this._full ? this.#actions() : nothing}`
  }

  #backButton() {
    return html`<uui-button
      id="back"
      look="secondary"
      compact
      label="Back to the list"
      @click=${() => this.dispatchEvent(new Event('crombolo-back'))}></uui-button>`
  }

  #full() {
    const full = this._full
    if (full.kind === 'translation') return this.#translation(full)
    if (full.kind === 'entry') return this.#entry(full)
    if (full.kind === 'handover')
      return this.#head('handover', full.workspace.name, handoverSays(full), stateTag(full))
    if (full.kind === 'not-approved')
      return html`${this.#head('not-approved', full.subject.name, `${full.by.name}, ${when(full.at)}`, stateTag(full))}
        <p>${full.workflows.join(', ')}</p>
        <blockquote>${full.reason}</blockquote>`
    return full.kind === 'comment' ? this.#comment(full) : this.#approval(full)
  }

  #head(kind, title, about, tag) {
    return html`<header>
      <small>${kindWord(kind)}</small>
      <h2>${title}</h2>
      <small>${about}</small>
      ${tag ? html`<uui-tag color=${tag[0]} look="secondary">${tag[1]}</uui-tag>` : nothing}
    </header>`
  }

  #actions() {
    const full = this._full
    if (full.kind === 'translation') return this.#translationActions(full)
    if (full.kind === 'entry') return this.#entryActions(full)
    if (full.kind === 'handover') return this.#handoverActions(full)
    if (full.kind === 'not-approved') return this.#notApprovedActions(full)
    return full.kind === 'comment' ? this.#commentActions(full) : this.#approvalActions(full)
  }

  #notApprovedActions(told) {
    if (told.state === 'read') return nothing
    return html`<footer>
      <uui-button
        look="secondary"
        label="Mark as read"
        ?disabled=${this._busy}
        @click=${() =>
          this.#run('Marked as read', () =>
            markNotApprovedRead(told.key).then(inboxChanged),
          )}></uui-button>
    </footer>`
  }

  #handoverActions(handed) {
    return html`<footer>
      <uui-button
        look="primary"
        label="Open workspace"
        @click=${() => showWorkspace(handed.workspace.key)}></uui-button>
      ${
        handed.state === 'read'
          ? nothing
          : html`<uui-button
              look="secondary"
              label="Mark as read"
              ?disabled=${this._busy}
              @click=${() =>
                this.#run('Marked as read', () =>
                  markHandoverRead(handed.key).then(inboxChanged),
                )}></uui-button>`
      }
    </footer>`
  }

  #approval({ request, sentBy, note, comparison, fresh, languages }) {
    const waiting = request.stages.filter((stage) => stage.state === 'waiting')
    const names = waiting.map(
      (stage) => request.workflow.stages.find((s) => s.alias === stage.alias)?.name ?? stage.alias,
    )
    const at = names.length > 0 ? `, at ${names.join(', ')}` : ''
    const times = describeWhen(request.action, request.schedule)
    const groups = comparison ? compareGroups(comparison, languages) : []
    const taking = request.action === 'unpublish'
    return html`${this.#head(
      'approval',
      request.nodeName,
      `${sentBy}, ${when(request.requestedAt)}`,
      stateTag({ kind: 'approval', state: request.state }),
    )}
      <p>${request.workflow.name}${at}</p>
      ${times ? html`<p>${times}</p>` : nothing}
      ${note ? html`<blockquote>${note}</blockquote>` : nothing}
      ${waiting
        .filter((stage) => stage.nobody)
        .map((stage) => html`<p class="problem">${stage.nobody}</p>`)}
      ${taking && comparisonOpen(request) ? html`<p>This page will be taken down.</p>` : nothing}
      ${fresh ? html`<p>This page is new.</p>` : nothing}
      ${comparison && groups.length === 0 ? html`<p>No differences.</p>` : nothing}
      <div class="changes">
        ${comparisonTables(groups, {
          before: 'Before',
          after: 'After',
          varies: comparison?.rows.some((row) => row.culture !== null),
        })}
      </div>`
  }

  #approvalActions({ request, mayOpen }) {
    const { approve, sendBack } = request.can
    const open = mayOpen
      ? html`<a href=${workflowTabHref(request.nodeKey, request.variant)} @click=${this.#follow}>Open page</a>`
      : nothing
    if (approve.length === 0 && sendBack.length === 0) return html`<footer>${open}</footer>`
    return html`<footer>
      <uui-textarea
        label="Note"
        placeholder="Note"
        .value=${this._note ?? ''}
        @input=${(event) => (this._note = event.target.value)}></uui-textarea>
      ${
        approve.length > 0
          ? html`<uui-button
              look="primary"
              color="positive"
              label="Approve"
              ?disabled=${this._busy}
              @click=${() => this.#decide('approve', 'Approved')}></uui-button>`
          : nothing
      }
      ${
        sendBack.length > 0
          ? html`<uui-button
              look="secondary"
              label="Send back"
              ?disabled=${this._busy}
              @click=${() => this.#decide('send-back', 'Sent back')}></uui-button>`
          : nothing
      }
      ${open}
    </footer>`
  }

  #follow = (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    history.pushState(null, '', event.currentTarget.href)
  }

  #value(entry, value) {
    if (value.redacted) return html`<em>Withheld</em>`
    if (value.file)
      return value.values.map(
        (src) =>
          html`<a href=${entryFileUrl(entry.id, src, this.side)} target="_blank" rel="noopener"
            >${src.split('/').pop()}</a
          > `,
      )
    return (value.labels ?? value.values).join(', ') || html`<em>Not answered</em>`
  }

  #entry(entry) {
    const reviewed = this.item?.reviewed
    return html`${this.#head(
      'entry',
      entry.formName,
      [when(entry.createDate), entry.culture, this.libraryName?.(entry.libraryKey)]
        .filter(Boolean)
        .join(', '),
      stateTag({ kind: 'entry', state: entry.state, reviewed }),
    )}
      ${entry.spam ? html`<uui-tag color="danger" look="secondary">Spam</uui-tag>` : nothing}
      <dl>
        ${entry.values.map(
          (value) => html`<dt>${value.fieldAlias}</dt>
            <dd>${this.#value(entry, value)}</dd>`,
        )}
      </dl>`
  }

  #entryActions(entry) {
    if (!this.manage) return nothing
    const { approvable, rejectable } = entryShown(entry)
    const set = (state, said) =>
      this.#run(said, () => setEntryState(entry.id, state, this.side).then(inboxChanged))
    return html`<footer>
      ${
        approvable
          ? html`<uui-button look="primary" color="positive" label="Approve" ?disabled=${this._busy} @click=${() => set('approved', 'Approved')}></uui-button>`
          : nothing
      }
      ${
        rejectable
          ? html`<uui-button look="secondary" label="Reject" ?disabled=${this._busy} @click=${() => set('rejected', 'Rejected')}></uui-button>`
          : nothing
      }
      <uui-button look="secondary" color="danger" label="Delete" ?disabled=${this._busy} @click=${() => this.#remove(entry)}></uui-button>
    </footer>`
  }

  #comment({ page, workspace, thread }) {
    return html`${this.#head(
      'comment',
      page.name,
      [placeOf(thread), workspace?.name].filter(Boolean).join(', '),
    )}
      ${thread.comments.map(
        (comment) => html`<article>
          <strong>${comment.author.name}</strong>
          <small>${when(comment.at)}</small>
          <p>${partsOf(comment.text, comment.mentions).map((part) => (part.mention ? html`<b>${part.text}</b>` : part.text))}</p>
        </article>`,
      )}`
  }

  #translation(job) {
    return html`${this.#head(
      'translation',
      job.name,
      translationAbout(job, when),
      this.item?.state && this.item.state !== 'review' ? stateTag(this.item) : undefined,
    )}
      <ul class="pages">
        ${job.items.map(
          (item) => html`<li>
            ${item.name}
            ${item.sourceChanged ? html`<uui-tag look="secondary">Changed since</uui-tag>` : nothing}
            ${
              item.problems.length
                ? html`<ul>
                    ${item.problems.map((p) => html`<li>${p.label}: ${p.says}</li>`)}
                  </ul>`
                : nothing
            }
          </li>`,
        )}
      </ul>`
  }

  #translationActions(job) {
    if (job.state !== 'review' || !job.workspace) return nothing
    return html`<footer>
      <uui-button
        look="primary"
        label="Review in its workspace"
        @click=${() => showWorkspace(job.workspace.key)}></uui-button>
    </footer>`
  }

  #commentActions({ thread }) {
    return html`<footer>
      <uui-button
        look="primary"
        label="Open page"
        ?disabled=${this._busy}
        @click=${() =>
          commentsState.openThread(thread.id).catch((error) => {
            this._message = error.message
          })}></uui-button>
      ${
        this.item?.state === 'read'
          ? nothing
          : html`<uui-button
              look="secondary"
              label="Mark as read"
              ?disabled=${this._busy}
              @click=${() =>
                this.#run('Marked as read', () =>
                  commentsApi('POST', '/read', { thread: thread.id }).then(inboxChanged),
                )}></uui-button>`
      }
    </footer>`
  }

  static styles = [
    comparisonStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-4);
        min-width: 0;
        padding: var(--uui-size-space-5) var(--uui-size-space-6) 0;
      }
      header {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
      }
      h2,
      p,
      dl,
      dd {
        margin: 0;
      }
      h2 {
        font-size: var(--uui-type-h4-size);
        line-height: 1.3;
      }
      small,
      dt {
        color: var(--uui-color-text-alt);
      }
      blockquote {
        margin: 0;
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        background: var(--uui-color-surface-alt);
        border-radius: var(--uui-border-radius);
      }
      dl {
        display: grid;
        grid-template-columns: minmax(90px, 1fr) 4fr;
        gap: var(--uui-size-space-3) var(--uui-size-space-5);
      }
      dd,
      article p {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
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
      footer:empty {
        display: none;
      }
      uui-textarea {
        flex: 1 0 100%;
        --uui-textarea-min-height: 40px;
      }
      .problem {
        color: var(--uui-color-danger-standalone);
      }
      .pages {
        margin: 0;
        padding-left: var(--uui-size-space-5);
      }
      #back {
        display: none;
        align-self: flex-start;
      }
      a {
        color: var(--uui-color-interactive-emphasis);
      }
      @container (max-width: 940px) {
        #back {
          display: inline-block;
        }
      }
    `,
  ]
}

/** Whether a request is still to be carried out, so its effect is in the future. */
const comparisonOpen = (request) => request.state === 'waiting' || request.state === 'scheduled'

customElements.define('crombolo-inbox-item', CromboloInboxItemElement)
