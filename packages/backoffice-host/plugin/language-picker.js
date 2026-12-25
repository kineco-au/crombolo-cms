/**
 * Story 581: the language Content, Media and Library are shown in, at the end of the menu under
 * Site. Where a language makes no difference it says *All languages* and is disabled; on a site
 * with one language it is not there (`languagePicker` in `language-model.js`).
 */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UMB_APP_LANGUAGE_CONTEXT } from '@umbraco-cms/backoffice/language'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_DISCARD_CHANGES_MODAL, umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { languagePicker } from './language-model.js'
import { changeLanguage } from './language-open-items.js'

export class CromboloLanguagePickerElement extends UmbLitElement {
  static properties = {
    place: { attribute: false },
    /** Whether something stands before it, which a line then keeps it apart from. */
    apart: { type: Boolean },
    _languages: { state: true },
    _chosen: { state: true },
    _user: { state: true },
    _open: { state: true },
    _active: { state: true },
    _at: { state: true },
  }

  #context

  constructor() {
    super()
    this._open = false
    this._active = 0
    this.consumeContext(UMB_APP_LANGUAGE_CONTEXT, (context) => {
      this.#context = context
      this.observe(
        context?.languages,
        (languages) => {
          this._languages = languages
        },
        'crombolo-languages',
      )
      this.observe(
        context?.appLanguageCulture,
        (culture) => {
          this._chosen = culture
        },
        'crombolo-language',
      )
    })
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (context) => {
      this.observe(
        context?.currentUser,
        (user) => {
          this._user = user
        },
        'crombolo-language-user',
      )
    })
  }

  connectedCallback() {
    super.connectedCallback()
    document.addEventListener('pointerdown', this.#outside)
    window.addEventListener('resize', this.#close)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    document.removeEventListener('pointerdown', this.#outside)
    window.removeEventListener('resize', this.#close)
  }

  #close = () => {
    this._open = false
  }

  #outside = (event) => {
    if (this._open && !event.composedPath().includes(this)) this.#close()
  }

  #show(picker) {
    const { right, bottom } = this.renderRoot.querySelector('button').getBoundingClientRect()
    this._at = { right: Math.max(8, window.innerWidth - right), top: bottom + 4 }
    this._active = picker.options.findIndex((option) => option.culture === picker.chosen)
    this._open = true
  }

  async #choose(culture) {
    this.#close()
    if (culture === this._chosen) return
    await changeLanguage(
      () =>
        umbOpenModal(this, UMB_DISCARD_CHANGES_MODAL).then(
          () => true,
          () => false,
        ),
      () => this.#context?.setLanguage(culture),
    )
  }

  #onKey(event, picker) {
    const { options } = picker
    if (!this._open) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      this.#show(picker)
      return
    }
    const to = {
      ArrowDown: Math.min(this._active + 1, options.length - 1),
      ArrowUp: Math.max(this._active - 1, 0),
      Home: 0,
      End: options.length - 1,
    }[event.key]
    if (to !== undefined) {
      event.preventDefault()
      this._active = to
      return
    }
    if (event.key === 'Tab') return this.#close()
    if (!['Enter', ' ', 'Escape'].includes(event.key)) return
    event.preventDefault()
    if (event.key === 'Escape') this.#close()
    else this.#choose(options[this._active].culture)
  }

  updated() {
    this.renderRoot.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }

  #readOnly() {
    return html`<span class="tag"
      ><umb-icon name="icon-lock" aria-hidden="true"></umb-icon
      ><umb-localize key="general_readOnly">Read-only</umb-localize></span
    >`
  }

  render() {
    const picker = languagePicker({
      place: this.place,
      languages: this._languages,
      chosen: this._chosen,
      user: this._user,
    })
    if (!picker) return nothing
    const { options, readOnly, disabled, label } = picker
    return html`${this.apart ? html`<span class="rule" aria-hidden="true"></span>` : nothing}<button
        type="button"
        role="combobox"
        aria-label=${`Language: ${label}`}
        aria-haspopup="listbox"
        aria-expanded=${this._open ? 'true' : 'false'}
        aria-controls="languages"
        aria-activedescendant=${this._open ? `language-${this._active}` : nothing}
        data-mark="language-picker"
        ?disabled=${disabled}
        @click=${() => (this._open ? this.#close() : this.#show(picker))}
        @keydown=${(event) => this.#onKey(event, picker)}
      >
        <span>${label}</span>${readOnly ? this.#readOnly() : nothing}
        <uui-symbol-expand open aria-hidden="true"></uui-symbol-expand>
      </button>
      ${
        this._open && !disabled
          ? html`<ul
              id="languages"
              role="listbox"
              aria-label="Language"
              style=${`right:${this._at.right}px;top:${this._at.top}px;max-height:calc(100vh - ${this._at.top + 8}px)`}
            >
              ${options.map(
                (option, index) =>
                  html`<li
                    id=${`language-${index}`}
                    role="option"
                    lang=${option.culture}
                    aria-selected=${option.culture === picker.chosen ? 'true' : 'false'}
                    ?data-active=${index === this._active}
                    @pointermove=${() => {
                      this._active = index
                    }}
                    @click=${() => this.#choose(option.culture)}
                  >
                    <span class="name">${option.name}</span>${
                      option.isDefault ? html`<span class="tag">Default</span>` : nothing
                    }${option.readOnly ? this.#readOnly() : nothing}
                  </li>`,
              )}
            </ul>`
          : nothing
      }`
  }

  static styles = css`
    :host {
      display: inline-flex;
      align-items: center;
      flex: none;
    }
    .rule {
      flex: none;
      width: 1px;
      height: 20px;
      margin: 0 var(--uui-size-space-4);
      background: var(--uui-color-border);
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      height: 28px;
      padding: 0 var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border);
      border-radius: 8px;
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
      font-size: var(--uui-type-small-size);
      white-space: nowrap;
      cursor: pointer;
    }
    button:hover:not([disabled]) {
      background: var(--uui-color-surface-emphasis);
    }
    button:focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: 1px;
    }
    button[disabled] {
      background: var(--uui-color-surface-alt);
      color: var(--uui-color-text-alt);
      cursor: default;
    }
    ul {
      position: fixed;
      z-index: 1000;
      box-sizing: border-box;
      width: max-content;
      min-width: 280px;
      max-width: calc(100vw - 16px);
      max-width: calc(100vw - 16px);
      margin: 0;
      padding: var(--uui-size-space-1);
      list-style: none;
      overflow-y: auto;
      background: var(--uui-color-surface);
      border: 1px solid var(--uui-color-border);
      border-radius: 8px;
      box-shadow: var(--uui-shadow-depth-2);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border-radius: 6px;
      color: var(--uui-color-text);
      font-size: var(--uui-type-small-size);
      cursor: pointer;
    }
    li[data-active] {
      background: var(--uui-color-surface-emphasis);
    }
    li[aria-selected='true'] {
      background: var(--uui-color-selected);
      color: var(--uui-color-selected-contrast);
      font-weight: 700;
    }
    li[aria-selected='true'][data-active] {
      background: var(--uui-color-selected-emphasis);
    }
    .name {
      flex: 1;
    }
    .tag {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 8px;
      border-radius: 99px;
      background: var(--uui-color-surface-alt);
      color: var(--uui-color-text);
      font-size: 12px;
      font-weight: 600;
    }
  `
}

customElements.define('crombolo-language-picker', CromboloLanguagePickerElement)
