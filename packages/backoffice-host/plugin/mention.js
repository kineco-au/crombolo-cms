/**
 * Someone a comment mentions (story 869): their handle in its text, and pointed at or reached with
 * the keyboard, their picture, name and handle.
 */
import { css, html, LitElement } from '@umbraco-cms/backoffice/external/lit'
import { partsOf } from './comments-model.js'
import { withHandle } from './person.js'

/** Long enough to move from the handle to what it shows. */
const LEAVES_AFTER_MS = 150

class CromboloMentionElement extends LitElement {
  static properties = { person: { attribute: false }, text: { type: String } }

  #leaving

  disconnectedCallback() {
    clearTimeout(this.#leaving)
    super.disconnectedCallback()
  }

  get #card() {
    return this.renderRoot.querySelector('#card')
  }

  #show = () => {
    clearTimeout(this.#leaving)
    const card = this.#card
    if (card.matches(':popover-open')) return
    card.showPopover()
    const at = this.renderRoot.querySelector('button').getBoundingClientRect()
    const { width, height } = card.getBoundingClientRect()
    const below = at.bottom + 4
    card.style.left = `${Math.max(8, Math.min(at.left, innerWidth - width - 8))}px`
    card.style.top = `${below + height > innerHeight ? Math.max(8, at.top - height - 4) : below}px`
  }

  #hide = () => {
    clearTimeout(this.#leaving)
    if (this.#card?.matches(':popover-open')) this.#card.hidePopover()
  }

  #leave = () => {
    clearTimeout(this.#leaving)
    this.#leaving = setTimeout(() => {
      if (!this.renderRoot.activeElement) this.#hide()
    }, LEAVES_AFTER_MS)
  }

  #key(event) {
    if (event.key !== 'Escape' || !this.#card.matches(':popover-open')) return
    event.stopPropagation()
    this.#hide()
  }

  render() {
    return html`<button
        type="button"
        aria-describedby="card"
        @mouseenter=${this.#show}
        @mouseleave=${this.#leave}
        @focus=${this.#show}
        @blur=${this.#hide}
        @click=${this.#show}
        @keydown=${this.#key}>${this.text}</button
      ><span id="card" role="tooltip" popover="manual" @mouseenter=${this.#show} @mouseleave=${this.#leave}
        >${withHandle(this.person, 48)}</span
      >`
  }

  static styles = css`
    button {
      display: inline;
      padding: 0;
      border: 0;
      background: none;
      color: var(--uui-color-interactive-emphasis);
      font: inherit;
      font-weight: 700;
      text-align: left;
      text-decoration: underline;
      cursor: default;
    }
    button:focus-visible { outline: 2px solid var(--uui-color-focus); outline-offset: 2px; }
    #card {
      position: fixed;
      inset: auto;
      box-sizing: border-box;
      max-width: min(320px, calc(100vw - 16px));
      margin: 0;
      padding: var(--uui-size-space-4);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      box-shadow: var(--uui-shadow-depth-2);
      font-weight: 700;
    }
    .handle { display: block; color: var(--uui-color-text-alt); font-weight: 400; }
  `
}

customElements.define('crombolo-mention', CromboloMentionElement)

/** A comment's text, each person it mentions as they are pointed at. */
export const saidIn = (comment) =>
  partsOf(comment.text, comment.mentions).map((part) =>
    part.person
      ? html`<crombolo-mention .person=${part.person} .text=${part.text}></crombolo-mention>`
      : part.text,
  )
