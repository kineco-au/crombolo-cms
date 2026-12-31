/**
 * The Inbox's chosen item (story 632): a workspace's request, a form entry with its
 * answers, a comment with its thread, or a translation back for review with its pages (story
 * 600), and what the reader may do about it. Says
 * `crombolo-decided`, with what was done, once something is, and `crombolo-tried` once what
 * failed is being tried again (story 745).
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { ask } from './ask.js'
import { placeOf } from './comments-model.js'
import { commentsApi, commentsState } from './comments-state.js'
import {
  deleteEntry,
  entryFileUrl,
  entryInFull,
  retryEntry,
  setEntryState,
} from './form-entries-client.js'
import {
  answerSays,
  entryAbout,
  entryShown,
  failedSays,
  sentFromWords,
} from './form-entries-words.js'
import {
  markGoLiveRead,
  markHandoverRead,
  markNotApprovedRead,
  markReadyRead,
  markRequestRead,
  readItem,
} from './inbox-client.js'
import { inboxChanged } from './inbox-count.js'
import {
  GO_LIVE_KINDS,
  goLiveOf,
  handoverSays,
  itemId,
  itemNamed,
  kindWord,
  READY_SAYS,
  rowOf,
  stateTag,
  translationAbout,
} from './inbox-model.js'
import { saidIn } from './mention.js'
import { showRelease } from './releases-state.js'
import { toldWords } from './workspace-go-live-model.js'
import { showWorkspace } from './workspaces-state.js'
import './workspace-review.js'
import { personIcon, personWhen } from './person.js'

const when = (at) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const READS = { ready: markReadyRead, request: markRequestRead }

export class CromboloInboxItemElement extends UmbLitElement {
  static properties = {
    item: { attribute: false },
    side: { attribute: false },
    manage: { type: Boolean },
    /** Alone on the screen, opened from a table, and not beside its list (story 744). */
    whole: { type: Boolean, reflect: true },
    _full: { state: true },
    _message: { state: true },
    _busy: { state: true },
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
    this.#load()
  }

  /** Reads it again, once something was done to it. */
  reload() {
    return this.#load()
  }

  focus() {
    this.renderRoot.querySelector('#back')?.focus()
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
    // Story 787: one approved and ready is all in its row too.
    if (named.kind === 'ready') {
      if (this.item?.kind === 'ready') this._full = { ...this.item }
      return
    }
    // Story 1138: and one asked for.
    if (named.kind === 'request') {
      if (this.item?.kind === 'request') this._full = { ...this.item }
      return
    }
    // Story 788: so is what its scheduler is told of a workspace.
    if (GO_LIVE_KINDS.includes(named.kind)) {
      if (this.item?.kind === named.kind) this._full = { ...this.item }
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

  async #tryAgain(entry) {
    this._busy = true
    this._message = undefined
    try {
      await retryEntry(entry.id, this.side)
      this.dispatchEvent(new Event('crombolo-tried'))
    } catch (error) {
      this._message = error.message
    } finally {
      this._busy = false
    }
  }

  /** What a decision was to do and did not, with why for someone who may review. */
  #failed(entry) {
    if (!entry.failed) return nothing
    return html`<div id="failed" role="status">
      <div>
        <strong>${failedSays(entry)}</strong>
        ${entry.failed.reason ? html`<span>${entry.failed.reason}</span>` : nothing}
      </div>
      ${
        this.manage
          ? html`<uui-button
              look="outline"
              label="Try again"
              ?disabled=${this._busy}
              @click=${() => this.#tryAgain(entry)}></uui-button>`
          : nothing
      }
    </div>`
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
    if (this.whole) return this.#whole()
    return html`${this.#backButton()}
      ${this._full ? this.#full() : this._message ? nothing : html`<uui-loader></uui-loader>`}
      ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
      ${this._full ? this.#actions() : nothing}`
  }

  #whole() {
    return html`<div id="page">
        ${this.#backButton()}
        ${this._message ? html`<p class="problem" role="alert">${this._message}</p>` : nothing}
        ${
          this._full
            ? html`<section>${this.#entry(this._full)}</section>`
            : this._message
              ? nothing
              : html`<uui-loader></uui-loader>`
        }
      </div>
      ${this._full ? this.#entryActions(this._full) : nothing}`
  }

  #backButton() {
    return html`<uui-button
      id="back"
      look=${this.whole ? 'outline' : 'secondary'}
      ?compact=${!this.whole}
      label="Back to the list"
      @click=${() => this.dispatchEvent(new Event('crombolo-back'))}></uui-button>`
  }

  #full() {
    const full = this._full
    if (full.kind === 'translation') return this.#translation(full)
    if (full.kind === 'entry') return this.#entry(full)
    if (full.kind === 'handover')
      return this.#head('handover', full.workspace.name, handoverSays(full), stateTag(full))
    if (full.kind === 'ready')
      return this.#head('ready', full.workspace.name, READY_SAYS, stateTag(full))
    if (full.kind === 'request')
      return html`${this.#head('request', full.workspace.name, personWhen({ ...full.by, when: when(full.at) }), stateTag(full))}
        <p>${rowOf(full).says}</p>
        ${full.note ? html`<blockquote>${full.note}</blockquote>` : nothing}`
    if (GO_LIVE_KINDS.includes(full.kind))
      return this.#head(full.kind, goLiveOf(full).name, toldWords(full), stateTag(full))
    if (full.kind === 'not-approved')
      return html`${this.#head('not-approved', full.subject.name, personWhen({ ...full.by, when: when(full.at) }), stateTag(full))}
        <p>${full.workflows.join(', ')}</p>
        <blockquote>${full.reason}</blockquote>`
    return full.kind === 'comment' ? this.#comment(full) : nothing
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
    if (['ready', 'request', ...GO_LIVE_KINDS].includes(full.kind)) return this.#readyActions(full)
    return full.kind === 'comment' ? this.#commentActions(full) : nothing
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

  #readyActions(told) {
    return html`<footer>
      ${
        told.page
          ? nothing
          : html`<uui-button
              look="primary"
              label="Open"
              @click=${() => (told.release ? showRelease(told.release.key) : showWorkspace(told.workspace.key))}></uui-button>`
      }
      ${
        told.state !== 'unread'
          ? nothing
          : html`<uui-button
              look="secondary"
              label="Mark as read"
              ?disabled=${this._busy}
              @click=${() =>
                this.#run('Marked as read', () =>
                  (READS[told.kind] ?? markGoLiveRead)(told.key).then(inboxChanged),
                )}></uui-button>`
      }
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

  #value(entry, value) {
    if (value.redacted) return html`<em>Withheld</em>`
    if (value.file)
      return value.values.map(
        (src) =>
          html`<a href=${entryFileUrl(entry.id, src, this.side)} target="_blank" rel="noopener"
            >${src.split('/').pop()}</a
          > `,
      )
    return answerSays(value) || html`<em>Not answered</em>`
  }

  #entry(entry) {
    const tag = stateTag({
      kind: 'entry',
      state: entry.state,
      reviewed: entry.reviewed ?? this.item?.reviewed,
    })
    const about = entryAbout(entry, [sentFromWords(entry.sentFrom)])
    const spam = entry.spam
      ? html`<uui-tag color="danger" look="secondary">Spam</uui-tag>`
      : nothing
    return html`${
      this.whole
        ? html`<header>
            <div id="title">
              <h1>${entry.formName}</h1>
              ${tag ? html`<uui-tag color=${tag[0]} look="secondary">${tag[1]}</uui-tag>` : nothing}
              ${spam}
            </div>
            <small>${about}</small>
          </header>`
        : html`${this.#head('entry', entry.formName, about, tag)}${spam}`
    }
      ${this.#failed(entry)}
      <dl>
        ${entry.values.map(
          (value) => html`<div>
            <dt>${value.label ?? value.fieldAlias}</dt>
            <dd>${this.#value(entry, value)}</dd>
          </div>`,
        )}
      </dl>`
  }

  #entryActions(entry) {
    if (!this.manage) return nothing
    const { approvable, rejectable } = entryShown(entry)
    const set = (state, said) =>
      this.#run(said, () => setEntryState(entry.id, state, this.side).then(inboxChanged))
    const approve = approvable
      ? html`<uui-button look="primary" color="positive" label="Approve" ?disabled=${this._busy} @click=${() => set('approved', 'Approved')}></uui-button>`
      : nothing
    const reject = rejectable
      ? html`<uui-button look="secondary" label="Reject" ?disabled=${this._busy} @click=${() => set('rejected', 'Rejected')}></uui-button>`
      : nothing
    const remove = html`<uui-button look="secondary" color="danger" label="Delete" ?disabled=${this._busy} @click=${() => this.#remove(entry)}></uui-button>`
    return this.whole
      ? html`<footer>${remove}${reject}${approve}</footer>`
      : html`<footer>${approve}${reject}${remove}</footer>`
  }

  #comment({ page, workspace, thread }) {
    return html`${this.#head(
      'comment',
      page.name,
      [thread.rejection ? 'Rejected' : placeOf(thread), workspace?.name].filter(Boolean).join(', '),
    )}
      ${thread.comments.map(
        (comment) => html`<article class="comment">
          ${personIcon(comment.author)}
          <div>
          <strong>${comment.author.name}</strong>
          <small>${when(comment.at)}</small>
          <p>${saidIn(comment)}</p>
          </div>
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
        label=${thread.rejection ? 'Open' : 'Open page'}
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
      #failed {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 16px;
        padding: 14px 16px;
        background: color-mix(in srgb, var(--uui-color-danger) 8%, var(--uui-color-surface));
        border: 1px solid color-mix(in srgb, var(--uui-color-danger) 35%, transparent);
        border-radius: var(--uui-border-radius);
      }
      #failed > div {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
        overflow-wrap: anywhere;
      }
      #failed strong {
        color: var(--uui-color-danger-emphasis);
      }
      blockquote {
        margin: 0;
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        background: var(--uui-color-surface-alt);
        border-radius: var(--uui-border-radius);
      }
      dl {
        display: grid;
        gap: var(--uui-size-space-3);
      }
      dl > div {
        display: grid;
        grid-template-columns: minmax(90px, 1fr) 3fr;
        gap: var(--uui-size-space-5);
      }
      dt {
        overflow-wrap: anywhere;
      }
      dd,
      .comment {
        display: flex;
        gap: var(--uui-size-space-3);
      }
      .comment > div {
        flex: 1;
        min-width: 0;
      }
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
      em {
        color: var(--uui-color-text-alt);
      }
      :host([whole]) {
        flex: 1;
        gap: 0;
        padding: 0;
      }
      #page {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-5);
        padding: var(--uui-size-layout-1);
      }
      :host([whole]) #back {
        display: inline-block;
      }
      section {
        display: flex;
        flex-direction: column;
        gap: var(--uui-size-space-5);
        box-sizing: border-box;
        width: 100%;
        max-width: 860px;
        padding: 22px 28px var(--uui-size-space-3);
        background: var(--uui-color-surface);
        border: 1px solid var(--uui-color-border);
        border-radius: var(--uui-border-radius);
      }
      #title {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
      }
      h1 {
        margin: 0;
        font-size: 22px;
        line-height: 1.3;
      }
      :host([whole]) dl {
        gap: 0;
      }
      :host([whole]) dl > div {
        grid-template-columns: minmax(90px, 220px) 1fr;
        gap: 24px;
        padding: 13px 0;
        border-bottom: 1px solid var(--uui-color-divider-standalone);
      }
      :host([whole]) dl > div:last-child {
        border-bottom: 0;
      }
      :host([whole]) footer {
        justify-content: flex-end;
        padding: 12px var(--uui-size-layout-1);
      }
      @container (max-width: 940px) {
        #back {
          display: inline-block;
        }
      }
    `,
  ]
}

customElements.define('crombolo-inbox-item', CromboloInboxItemElement)
