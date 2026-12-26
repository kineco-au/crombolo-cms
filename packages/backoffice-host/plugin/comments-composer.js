/**
 * Where a comment is written (story 583): a new one, an answer or a change to one, with the
 * people who can be mentioned offered after an "@". Raises `send` and `cancel`.
 */
import { UmbElementMixin } from '@umbraco-cms/backoffice/element-api'
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { mentionAt, stillMentioned, withMention } from './comments-model.js'
import { commentsApi, commentsState } from './comments-state.js'
import { withHandle } from './person.js'

class CromboloCommentComposerElement extends UmbElementMixin(LitElement) {
  static properties = {
    label: { type: String },
    action: { type: String },
    text: { type: String },
    mentions: { attribute: false },
    /** The item it is on, where it is not the page open: `{ kind, key }`, and whether its rejection. */
    about: { attribute: false },
    cancellable: { type: Boolean },
    focused: { type: Boolean },
    _people: { state: true },
    _at: { state: true },
    _busy: { state: true },
    _error: { state: true },
  }

  #asked = 0
  #picked = []

  constructor() {
    super()
    this.text = ''
    this.mentions = []
    this._people = []
    this._at = 0
  }

  firstUpdated() {
    this.#picked = [...this.mentions]
    if (this.focused) this.#box.focus()
  }

  get #box() {
    return this.renderRoot.querySelector('textarea')
  }

  async #typed() {
    this.text = this.#box.value
    const at = mentionAt(this.text, this.#box.selectionStart, this.#picked)
    const asked = ++this.#asked
    if (!at) {
      this._people = []
      return
    }
    const asks = new URLSearchParams({ q: at.query })
    if (this.about?.rejection) {
      asks.set('item', this.about.key)
      if (this.about.kind) asks.set('kind', this.about.kind)
    } else asks.set('page', commentsState.page?.key ?? this.about?.key ?? '')
    const found = await commentsApi(
      'GET',
      `/people?${asks}`,
      undefined,
      this.about ? commentsState.workspace?.key : undefined,
    ).catch(() => undefined)
    if (asked !== this.#asked) return
    this._people = found?.items ?? []
    this._at = 0
  }

  async #mention(person) {
    const { text, caret } = withMention(this.text, this.#box.selectionStart, person)
    this.#asked++
    this.#picked.push(person)
    this._people = []
    this.text = text
    await this.updateComplete
    this.#box.value = text
    this.#box.focus()
    this.#box.setSelectionRange(caret, caret)
  }

  #key(event) {
    if (this._people.length === 0) {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) this.#send()
      return
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) this._at = (this._at + step + this._people.length) % this._people.length
    else if (event.key === 'Enter' || event.key === 'Tab') this.#mention(this._people[this._at])
    else if (event.key === 'Escape') this._people = []
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  async #send() {
    if (this._busy || !this.text.trim()) return
    this._busy = true
    this._error = undefined
    const mentions = stillMentioned(this.text, this.#picked).map((p) => p.key)
    try {
      await this.send(this.text, mentions)
      this.text = ''
      this.#picked = []
    } catch (error) {
      this._error = error.message
    } finally {
      this._busy = false
    }
  }

  render() {
    return html`<label for="text">${this.label}</label>
      <textarea
        id="text"
        rows="3"
        maxlength="4000"
        .value=${this.text}
        aria-invalid=${this._error ? 'true' : nothing}
        aria-describedby=${this._error ? 'error' : nothing}
        aria-controls=${this._people.length > 0 ? 'people' : nothing}
        aria-activedescendant=${this._people.length > 0 ? `person-${this._at}` : nothing}
        @input=${this.#typed}
        @keydown=${this.#key}></textarea>
      ${
        this._people.length > 0
          ? html`<ul id="people" role="listbox" aria-label="People">
              ${this._people.map(
                (person, i) =>
                  html`<li
                    id=${`person-${i}`}
                    role="option"
                    aria-selected=${i === this._at ? 'true' : 'false'}
                    @mousedown=${(event) => {
                      event.preventDefault()
                      this.#mention(person)
                    }}>
                    ${withHandle(person, 28)}
                  </li>`,
              )}
            </ul>`
          : nothing
      }
      ${this._error ? html`<p id="error" role="alert">${this._error}</p>` : nothing}
      <div class="actions">
        ${
          this.cancellable
            ? html`<uui-button
                label="Cancel"
                @click=${() => this.dispatchEvent(new Event('cancel'))}></uui-button>`
            : nothing
        }
        <uui-button
          look="primary"
          label=${this.action}
          ?disabled=${this._busy || !this.text.trim()}
          @click=${this.#send}></uui-button>
      </div>`
  }

  static styles = css`
    :host { display: flex; flex-direction: column; gap: var(--uui-size-space-2); position: relative; }
    label { font-weight: 700; }
    textarea {
      box-sizing: border-box;
      width: 100%;
      padding: var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: inherit;
      font: inherit;
      resize: vertical;
    }
    textarea:focus-visible { outline: 2px solid var(--uui-color-focus); }
    textarea[aria-invalid] { border-color: var(--uui-color-danger); }
    .handle { color: var(--uui-color-text-alt); }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      box-shadow: var(--uui-shadow-depth-2);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      cursor: pointer;
    }
    li[aria-selected='true'], li:hover { background: var(--uui-color-surface-emphasis); }
    p { margin: 0; color: var(--uui-color-danger-standalone); }
    .actions { display: flex; justify-content: flex-end; gap: var(--uui-size-space-2); }
  `
}

customElements.define('crombolo-comment-composer', CromboloCommentComposerElement)
