/**
 * Story 1149: a change's own page: what it changes, where it is published, scheduled or sent for
 * approval, and what else may be done; once published, what it changed and its undo.
 */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { discardChange } from './change-discard.js'
import { changeJobs } from './change-jobs.js'
import {
  backTo,
  changeButtons,
  changeHead,
  itemRow,
  itemsOf,
  publishedTimes,
  savedForApproval,
  PAGE_WORDS as WORDS,
} from './change-page-model.js'
import { undoOf, undoPublished } from './change-undo.js'
import { undoLinks } from './change-undo-model.js'
import { changesApi } from './changes-client.js'
import { CHANGES_WORDS } from './changes-list-model.js'
import { changesStyles } from './changes-styles.js'
import './comments-count.js'
import { actionButton } from './dialog-actions.js'
import { personOf } from './person.js'
import { tagged } from './release-parts.js'
import { switchWorkspace } from './workspace-choosing.js'
import { workspacesApi } from './workspace-client.js'
import { inWords } from './workspace-go-live.js'
import './workspace-notifications.js'
import './workspace-scheduling.js'
import { readsAsk } from './workspace-scheduling-model.js'
import {
  APPROVALS_KEY,
  changeAddress,
  changeOpenedFrom,
  changesAddress,
  inboxAddress,
  keepForApproval,
  showChange,
  showChanges,
  showInbox,
  showWorkspace,
  watchWorkspaces,
  workspacesChanged,
} from './workspaces-state.js'

const KINDS = { work: 'secondary', request: 'secondary', discard: 'danger', undo: 'danger' }

export class CromboloChangePageElement extends UmbLitElement {
  static properties = {
    /** The change's id, or the key of the workspace it is. */
    change: { attribute: false },
    _read: { state: true },
    _missing: { state: true },
    _says: { state: true },
    /** What is said of an undo that takes long. */
    _waits: { state: true },
    _busy: { state: true },
    _user: { state: true },
  }

  #stop
  #reads = 0

  constructor() {
    super()
    this._says = ''
    this._waits = ''
    this._missing = ''
    this._busy = false
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (person) => {
        this._user = person
      })
    })
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = watchWorkspaces((what) => {
      if (what === 'changed') void this.#load()
    })
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
  }

  willUpdate(changed) {
    if (!changed.has('change')) return
    this._read = undefined
    this._says = ''
    this._waits = ''
    void this.#load()
  }

  async #load() {
    const read = ++this.#reads
    const stale = () => read !== this.#reads || !this.isConnected
    try {
      const change = await changesApi.one(this.change)
      if (stale()) return
      const waits = change.stands !== 'published' && change.stands !== 'undone'
      // One that is a workspace has its page among those.
      if (waits && !change.changeOnly) return showWorkspace(change.workspaceKey, 'info', true)
      const view = change.workspaceKey
        ? await workspacesApi.view(change.workspaceKey).catch(() => undefined)
        : undefined
      if (stale()) return
      this._read = { change, waits, view }
      this._missing = ''
      if (!waits && !this._busy && changeJobs.holds(undoOf(change.id)))
        void this.#does(() => this.#returned(change.id))
    } catch (error) {
      if (stale()) return
      this._read = undefined
      this._missing = error.message
    }
  }

  async #does(work) {
    this._busy = true
    this._says = ''
    try {
      await work()
    } catch (error) {
      this._says = inWords(error).message
    } finally {
      this._busy = false
    }
  }

  #act(action) {
    const { change, view } = this._read
    const { name } = changeHead(change)
    if (action === 'request') return showWorkspace(view.key, 'request')
    return this.#does(async () => {
      if (action === 'work') {
        const { key } = view
        await workspacesApi.editable(key)
        workspacesChanged()
        await switchWorkspace(key, { reopen: false })
        showWorkspace(key)
      } else if (action === 'discard') {
        const items = itemsOf(change).map((item) => itemRow(item))
        if (!(await discardChange(name, items, () => workspacesApi.discard(view.key)))) return
        // It has gone: there is nothing to read again.
        this.#stop?.()
        showChanges()
        workspacesChanged()
      } else {
        await this.#undone(change.id, await undoPublished(change.id, name))
      }
    })
  }

  #shows(id) {
    return this.isConnected && this._read?.change.id === id
  }

  async #undone(id, done) {
    if (!done) return this.#returned(id)
    workspacesChanged()
    if (!this.#shows(id)) return
    // One whose answer was cut off says only which workspace it made.
    const made = done.change ?? done.undoWorkspace
    if (made) return showChange(made.key)
    this._says = (done.warnings ?? []).join(' ')
    await this.#load()
  }

  /** Come back to while it is still undone, it waits on as if it had never been left. */
  async #returned(id) {
    const ending = changeJobs.returned(undoOf(id), (line) => {
      if (this.#shows(id)) this._waits = line
    })
    if (ending) await this.#undone(id, await ending)
  }

  /** What was done in *Scheduling*. */
  #done({ did, changeId, forApproval = [] }) {
    if (did === 'rejected') return showChanges()
    if (did === 'declined') return showInbox()
    if (did === 'published' && changeId) {
      keepForApproval(changeId, forApproval)
      if (changeId !== this.change) return showChange(changeId, true, changeOpenedFrom())
    }
    return this.#load()
  }

  #head() {
    const { change, view, waits } = this._read
    const head = changeHead(change, {
      me: this._user?.unique,
      conflicts: waits && view?.staged ? view.conflicts : 0,
    })
    const by = (who) => (who ? html` by ${personOf(who)}` : nothing)
    return html`<div class="head">
      <div class="words">
        <h1>${head.name}</h1>
        <span class="quiet">${head.line}${by(head.by)}</span>
        ${head.was ? html`<span class="quiet">${head.was.line}${by(head.was.by)}</span>` : nothing}
        ${undoLinks(change).map(({ says, id, name }) => html`<span class="quiet">${says} <a href=${changeAddress(id)}>${name}</a></span>`)}
      </div>
      ${change.workspaceKey && !waits ? html`<crombolo-workspace-talk .workspaceKey=${change.workspaceKey}></crombolo-workspace-talk>` : nothing}
      ${head.tag ? tagged(head.tag) : nothing}
    </div>`
  }

  #items() {
    const { change, waits } = this._read
    let kept = null
    try {
      kept = sessionStorage.getItem(`${APPROVALS_KEY}${change.id}`)
    } catch {}
    const at = { user: this._user, waits, forApproval: savedForApproval(kept) }
    const rows = itemsOf(change).map((item) => itemRow(item, at))
    return html`<section aria-labelledby="items">
      <h2 id="items">${waits ? WORDS.changes : WORDS.changed}</h2>
      ${
        rows.length === 0
          ? html`<p class="row">${WORDS.nothing}</p>`
          : html`<ul>
              ${rows.map(
                (row) => html`<li>
                  <span class="words"><strong>${row.name}</strong>${row.place ? html`<span class="quiet">${row.place}</span>` : nothing}</span>
                  ${tagged(row.tag)}
                  ${row.link ? html`<a href=${new URL(row.link.path, document.baseURI).pathname} aria-label=${`${row.link.label}: ${row.name}`}>${row.link.label}</a>` : nothing}
                </li>`,
              )}
            </ul>`
      }
    </section>`
  }

  render() {
    const page = backTo(this._read?.change, changeOpenedFrom())
    const back = page
      ? html`<a class="back" href=${new URL(page.path, document.baseURI).pathname}>${page.label}</a>`
      : html`<a class="back" href=${changesAddress()}>${CHANGES_WORDS.back}</a>`
    if (this._missing) return html`${back}<p>${this._missing}</p>`
    if (!this._read) return back
    const { change, view, waits } = this._read
    const published = publishedTimes(change, view)
    const staged = waits && view?.staged === true
    const done = (what) => this.#done(what)
    const buttons = changeButtons(change, waits ? view : undefined)
    const asked = waits && readsAsk(view)
    return html`${asked ? html`<a class="back" href=${inboxAddress()}>${WORDS.inbox}</a>` : back} ${this.#head()}
      ${asked ? html`<crombolo-publish-request .asks=${view.asks}></crombolo-publish-request>` : nothing}
      ${staged ? html`<crombolo-scheduling .workspace=${view} .conflicts=${'alone'}></crombolo-scheduling>` : nothing}
      ${this.#items()}
      ${
        waits && view
          ? html`<crombolo-scheduling
              .workspace=${view}
              .conflicts=${staged ? 'apart' : undefined}
              .done=${done}
            ></crombolo-scheduling>`
          : published
            ? html`<crombolo-scheduling .published=${published}></crombolo-scheduling>`
            : nothing
      }
      ${this._waits ? html`<p class="quiet" role="status">${this._waits}</p>` : nothing}
      ${this._says ? html`<p class="wrong" role="alert">${this._says}</p>` : nothing}
      ${
        buttons.length > 0
          ? html`<div class="buttons">
              ${buttons.map(({ action, label }) =>
                actionButton({
                  kind: KINDS[action],
                  label,
                  disabled: this._busy,
                  onClick: () => this.#act(action),
                }),
              )}
            </div>`
          : nothing
      }`
  }

  static styles = [
    changesStyles,
    css`
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
      }
      .buttons {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }
    `,
  ]
}

customElements.define('crombolo-change-page', CromboloChangePageElement)
