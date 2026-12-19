/**
 * The Comments panel beside the page (story 583): its threads, open or resolved, in every
 * language, each answered, resolved and opened again, and one's own comments changed or
 * deleted. There only while a page is open. Story 675: one thread with one reply field; a
 * page with no thread of its own shows one field, which starts it, and a field's thread is
 * started from the field.
 */
import { UmbElementMixin } from '@umbraco-cms/backoffice/element-api'
import { css, html, LitElement, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { ask } from './ask.js'
import './comments-composer.js'
import { listed, partsOf, placeOf, startsThread } from './comments-model.js'
import { COMMENTS_PANEL, commentsState } from './comments-state.js'
import { SIDE_PANEL_CONTEXT } from './side-panel/layout.js'

/** How long no page may be open, as one gives way to the next, before the panel goes. */
const GONE_AFTER_MS = 600

const when = (at) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export default class CromboloCommentsPanelElement extends UmbElementMixin(LitElement) {
  static properties = {
    _resolved: { state: true },
    _editing: { state: true },
    _error: { state: true },
  }

  #panels
  #active
  #reopen = false
  #leaving
  #changed = () => {
    const picked = commentsState.threads.find((t) => t.id === commentsState.picked)
    if (picked && picked.id !== this.#shown) this._resolved = Boolean(picked.resolved)
    this.#shown = picked?.id
    this.#follow()
    this.requestUpdate()
  }
  #shown
  #show = () => this.#panels?.open(COMMENTS_PANEL)

  constructor() {
    super()
    this._resolved = false
    this.consumeContext(SIDE_PANEL_CONTEXT, (panels) => {
      this.#panels = panels
      if (!panels) return
      this.observe(panels.active, (active) => {
        this.#active = active
      })
      this.#follow()
    })
  }

  connectedCallback() {
    super.connectedCallback()
    commentsState.addEventListener('change', this.#changed)
    commentsState.addEventListener('show', this.#show)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    clearTimeout(this.#leaving)
    commentsState.removeEventListener('change', this.#changed)
    commentsState.removeEventListener('show', this.#show)
  }

  /** Comes and goes with the page, open again when the next one is. */
  #follow() {
    clearTimeout(this.#leaving)
    if (commentsState.page) {
      this.#panels?.setAvailable(COMMENTS_PANEL, true)
      if (this.#reopen) this.#show()
      this.#reopen = false
      return
    }
    this.#leaving = setTimeout(() => {
      if (this.#active === COMMENTS_PANEL) this.#reopen = true
      this.#panels?.setAvailable(COMMENTS_PANEL, false)
    }, GONE_AFTER_MS)
  }

  async #change(method, path, body) {
    this._error = undefined
    try {
      await commentsState.change(method, path, body)
    } catch (error) {
      this._error = error.message
    }
  }

  async #delete(comment) {
    const sure = await ask(this, {
      headline: 'Delete comment',
      content: 'Delete this comment?',
      confirmLabel: 'Delete',
    })
    if (sure) await this.#change('DELETE', `/${comment.id}`)
  }

  #comment(comment) {
    if (this._editing === comment.id)
      return html`<crombolo-comment-composer
        label="Change comment"
        action="Save"
        cancellable
        focused
        .text=${comment.text}
        .mentions=${comment.mentions}
        .send=${async (text, mentions) => {
          await commentsState.change('PUT', `/${comment.id}`, { text, mentions })
          this._editing = undefined
        }}
        @cancel=${() => {
          this._editing = undefined
        }}></crombolo-comment-composer>`
    return html`<div class="comment">
      <uui-avatar name=${comment.author.name}></uui-avatar>
      <div>
        <strong>${comment.author.name}</strong>
        <time datetime=${comment.at}>${when(comment.at)}${comment.editedAt ? ', edited' : ''}</time>
        <p>${partsOf(comment.text, comment.mentions).map((part) =>
          part.mention ? html`<b>${part.text}</b>` : part.text,
        )}</p>
        ${
          comment.mayEdit || comment.mayDelete
            ? html`<div class="own">
                ${
                  comment.mayEdit
                    ? html`<button type="button" @click=${() => {
                        this._editing = comment.id
                      }}>Edit</button>`
                    : nothing
                }
                ${
                  comment.mayDelete
                    ? html`<button type="button" @click=${() => this.#delete(comment)}>Delete</button>`
                    : nothing
                }
              </div>`
            : nothing
        }
      </div>
    </div>`
  }

  #thread(thread) {
    const picked = commentsState.picked === thread.id
    const more = thread.comments.length - 1
    return html`<li ?picked=${picked}>
      <div class="place">
        <button
          type="button"
          aria-expanded=${picked ? 'true' : 'false'}
          @click=${() => commentsState.pick(thread.id)}>${placeOf(thread)}</button>
        <uui-button
          compact
          look="outline"
          label=${thread.resolved ? 'Reopen' : 'Resolve'}
          @click=${() =>
            this.#change(
              'POST',
              `/threads/${thread.id}/${thread.resolved ? 'reopen' : 'resolve'}`,
            )}></uui-button>
      </div>
      ${
        picked
          ? html`${repeat(
              thread.comments,
              (c) => c.id,
              (c) => this.#comment(c),
            )}
            <crombolo-comment-composer
              label="Reply"
              action="Reply"
              .send=${(text, mentions) =>
                commentsState.change('POST', `/threads/${thread.id}/reply`, {
                  text,
                  mentions,
                })}></crombolo-comment-composer>`
          : html`${this.#comment(thread.comments[0])}
            ${
              more > 0
                ? html`<button type="button" class="more" @click=${() => commentsState.pick(thread.id)}>
                    ${more} ${more === 1 ? 'reply' : 'replies'}
                  </button>`
                : nothing
            }`
      }
    </li>`
  }

  render() {
    if (!commentsState.page) return nothing
    const { threads, open, draft } = commentsState
    const shown = listed(threads, this._resolved)
    const error = this._error ?? commentsState.error
    // Story 675: the page's own thread is answered, not started again.
    const starts = startsThread(threads)
    return html`
      <div class="show" role="group" aria-label="Show">
        <uui-button
          compact
          look=${this._resolved ? 'default' : 'secondary'}
          aria-pressed=${this._resolved ? 'false' : 'true'}
          label=${`Open (${open})`}
          @click=${() => {
            this._resolved = false
          }}></uui-button>
        <uui-button
          compact
          look=${this._resolved ? 'secondary' : 'default'}
          aria-pressed=${this._resolved ? 'true' : 'false'}
          label="Resolved"
          @click=${() => {
            this._resolved = true
          }}></uui-button>
      </div>
      ${error ? html`<p role="alert">${error}</p>` : nothing}
      ${
        shown.length === 0 && !error && (this._resolved || !starts)
          ? html`<p>${this._resolved ? 'No resolved comments.' : 'No open comments.'}</p>`
          : html`<ol>${repeat(
              shown,
              (t) => t.id,
              (t) => this.#thread(t),
            )}</ol>`
      }
      ${
        draft
          ? html`<crombolo-comment-composer
              class="new"
              label=${`Comment on ${draft.name}`}
              action="Comment"
              cancellable
              focused
              .send=${(text, mentions) => commentsState.start(text, mentions)}
              @cancel=${() => commentsState.cancel()}></crombolo-comment-composer>`
          : starts && !this._resolved
            ? html`<crombolo-comment-composer
                class="new"
                label="Comment on the page"
                action="Comment"
                .send=${(text, mentions) => commentsState.start(text, mentions)}></crombolo-comment-composer>`
            : nothing
      }
    `
  }

  static styles = css`
    :host { display: block; }
    .show { display: flex; gap: var(--uui-size-space-2); padding: var(--uui-size-space-3) var(--uui-size-space-4); }
    .new { display: block; margin: var(--uui-size-space-4); }
    p { margin: 0; }
    :host > p, p[role='alert'] { padding: var(--uui-size-space-4); }
    p[role='alert'] { color: var(--uui-color-danger-standalone); }
    ol { margin: 0; padding: 0; list-style: none; }
    li {
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-4);
      padding: var(--uui-size-space-4);
      border-top: 1px solid var(--uui-color-divider);
    }
    li[picked] { background: var(--uui-color-surface-alt); }
    .place { display: flex; align-items: center; justify-content: space-between; }
    button {
      padding: 0;
      border: 0;
      background: none;
      color: var(--uui-color-interactive);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    button:hover { color: var(--uui-color-interactive-emphasis); text-decoration: underline; }
    button:focus-visible { outline: 2px solid var(--uui-color-focus); }
    .place button { font-weight: 700; }
    .comment { display: flex; gap: var(--uui-size-space-3); }
    .comment > div { min-width: 0; flex: 1; }
    .comment p { white-space: pre-wrap; overflow-wrap: anywhere; }
    uui-avatar { flex: none; font-size: 12px; }
    time, .own, .more { font-size: var(--uui-type-small-size); }
    time { color: var(--uui-color-text-alt); }
    .own { display: flex; gap: var(--uui-size-space-4); }
  `
}

customElements.define('crombolo-comments-panel', CromboloCommentsPanelElement)
