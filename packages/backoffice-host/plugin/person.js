/**
 * A person, wherever the back office names one (story 868): their picture, or their initials on a
 * colour of their own, with their name in words beside it. `alone` draws the picture without the
 * name, for a screen that has it in words of its own, so it is always skipped by a screen reader.
 * What is put inside goes after the name.
 */
import { css, html, LitElement, nothing } from '@umbraco-cms/backoffice/external/lit'
import { pictures } from './people-pictures.js'
import { avatarHue, initials } from './person-model.js'

export class CromboloPersonElement extends LitElement {
  static properties = {
    /** Their key, where they have an account here. */
    key: { type: String },
    name: { type: String },
    /** 24 beside a name in a list, 32 in comments and history. */
    size: { type: Number, reflect: true },
    alone: { type: Boolean, reflect: true },
    /** A picture to show in place of the one kept. */
    picture: { type: String },
    _picture: { state: true },
  }

  #following
  #stop

  constructor() {
    super()
    this.size = 24
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.#stop?.()
    this.#stop = undefined
    this.#following = undefined
  }

  connectedCallback() {
    super.connectedCallback()
    this.requestUpdate()
  }

  willUpdate() {
    const key = this.picture ? undefined : this.key
    if (key === this.#following || !this.isConnected) return
    this.#stop?.()
    this.#following = key
    const show = () => {
      this._picture = key ? pictures.of(key) : undefined
    }
    this.#stop = key ? pictures.follow(key, show) : undefined
    show()
  }

  render() {
    const picture = this.picture ?? this._picture
    return html`<span class=${`icon hue-${avatarHue(this.name)}`} style=${`--size: ${this.size}px`} aria-hidden="true"
        >${picture ? html`<img src=${picture} alt="" />` : initials(this.name)}</span
      >${this.alone ? nothing : html`<span class="name">${this.name}<slot></slot></span>`}`
  }

  static styles = css`
    :host {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      max-width: 100%;
      vertical-align: middle;
    }
    :host([alone]) {
      flex: none;
      vertical-align: top;
    }
    :host([hidden]) {
      display: none;
    }
    .icon {
      flex: none;
      display: inline-grid;
      place-items: center;
      overflow: hidden;
      width: var(--size);
      height: var(--size);
      border-radius: 50%;
      color: #4a2c1f;
      font-size: calc(var(--size) * 0.4);
      font-weight: 700;
      line-height: 1;
      user-select: none;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .name {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    /* Soft colours, dark ink on each: the same in light and dark. */
    .hue-0 { background: #f6dccf; }
    .hue-1 { background: #dcebdc; }
    .hue-2 { background: #ece0f3; }
    .hue-3 { background: #f7e8c6; }
    .hue-4 { background: #d9e8f2; }
    .hue-5 { background: #f3dbe2; }
  `
}

/** A person beside what is said of them; `after` follows their name: ", today 09:42". */
export const personOf = (who, after = '', size = 24) =>
  html`<crombolo-person .key=${who.key} .name=${who.name} .size=${size}>${after}</crombolo-person>`

/** A person with what they are mentioned by after their name, as `.handle` (story 869). */
export const withHandle = (who, size) =>
  personOf(who, who.handle ? html` <span class="handle">@${who.handle}</span>` : '', size)

/** Their picture alone, beside a name the screen has in words of its own. */
export const personIcon = (who, size = 32) =>
  html`<crombolo-person alone .key=${who.key} .name=${who.name} .size=${size}></crombolo-person>`

/** Who did something and when: "Tom Reyes, today 10:05"; the time alone where nobody is known. */
export const personWhen = (by, size) =>
  !by ? nothing : by.name ? personOf(by, by.when && `, ${by.when}`, size) : by.when

customElements.define('crombolo-person', CromboloPersonElement)
