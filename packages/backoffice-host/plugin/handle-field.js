/**
 * The handle a person is mentioned by, typed and checked as it is (story 869): their own in *Your
 * profile*, or with `user` another person's on the Users screens. Raises `handle` as it changes;
 * whoever holds it calls `save()`.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { callerOf } from './api.js'
import { handleProblem, handleTyped } from './handle-model.js'

const CHECKED_AFTER_MS = 250

const calls = callerOf('handle')

export class CromboloHandleFieldElement extends LitElement {
  static properties = {
    user: { type: String },
    /** What was typed before and not saved, to go on with. */
    typed: { type: String },
    _kept: { state: true },
    _typed: { state: true },
    _problem: { state: true },
    _mayChange: { state: true },
  }

  #checking
  #asked = 0

  constructor() {
    super()
    this._problem = ''
  }

  willUpdate(changed) {
    if (changed.has('user') || !this.hasUpdated) void this.#read()
  }

  disconnectedCallback() {
    clearTimeout(this.#checking)
    super.disconnectedCallback()
  }

  #of(more = {}) {
    const asks = new URLSearchParams({ ...more, ...(this.user ? { user: this.user } : {}) })
    return asks.size > 0 ? `?${asks}` : ''
  }

  async #read() {
    const user = this.user
    this._typed = undefined
    this._problem = ''
    const found = await calls(this.#of()).catch(() => undefined)
    if (user !== this.user) return
    this._kept = found?.handle ?? undefined
    this._mayChange = found?.mayChange === true
    if (this.typed !== undefined && this.mayChange) this.#take(this.typed)
    else this.#said()
  }

  /** Whether there is one: a service account has none. */
  get known() {
    return this._kept !== undefined
  }

  get mayChange() {
    return this._mayChange === true
  }

  get changed() {
    return this.known && this._typed !== undefined && handleTyped(this._typed) !== this._kept
  }

  get problem() {
    return this.changed ? this._problem : ''
  }

  #said() {
    this.dispatchEvent(new Event('handle'))
  }

  #take(typed) {
    this._typed = typed
    this._problem = handleProblem(this._typed)
    clearTimeout(this.#checking)
    const asked = ++this.#asked
    this.#said()
    if (this._problem || !this.changed) return
    this.#checking = setTimeout(async () => {
      const handle = handleTyped(this._typed)
      const answer = await calls(`/check${this.#of({ handle })}`).catch(() => undefined)
      if (asked !== this.#asked) return
      this._problem = answer?.problem ?? ''
      this.#said()
    }, CHECKED_AFTER_MS)
  }

  /** Keeps what was typed; throws in words where it can't be had. */
  async save() {
    if (!this.changed) return
    clearTimeout(this.#checking)
    this.#asked++
    try {
      const body = { handle: handleTyped(this._typed) }
      const { handle } = await calls(this.#of(), { method: 'PUT', body })
      this._kept = handle
      this._typed = undefined
      this._problem = ''
    } catch (error) {
      this._problem = error.message
      throw error
    } finally {
      this.#said()
    }
  }

  render() {
    if (!this.known) return nothing
    if (!this.mayChange) return html`@${this._kept}`
    return html`<uui-input
        label="Handle"
        maxlength="31"
        autocomplete="off"
        spellcheck="false"
        .value=${this._typed ?? this._kept}
        ?error=${this.problem !== ''}
        @input=${(event) => this.#take(event.target.value)}
        ><span slot="prepend" aria-hidden="true">@</span></uui-input
      >
      <p role="status">${this.problem}</p>`
  }

  static styles = css`
    :host { display: block; }
    uui-input { width: 100%; }
    span { padding-left: var(--uui-size-space-3); color: var(--uui-color-text-alt); }
    p { margin: var(--uui-size-space-1) 0 0; color: var(--uui-color-danger-standalone); }
    p:empty { display: none; }
  `
}

customElements.define('crombolo-handle-field', CromboloHandleFieldElement)
