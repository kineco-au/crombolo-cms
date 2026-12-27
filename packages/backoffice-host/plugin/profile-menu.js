/**
 * The picture at the top right and the menu it opens (story 870): *Your profile*, *View as* for
 * an administrator, and *Sign out*. In place of the client's `Umb.HeaderApp.CurrentUser`.
 */
import { UMB_AUTH_CONTEXT } from '@umbraco-cms/backoffice/auth'
import { getInitials, UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT } from '@umbraco-cms/backoffice/management-api'
import { umbOpenModal } from '@umbraco-cms/backoffice/modal'
import { pictures } from './people-pictures.js'
import { personIcon } from './person.js'
import { MENU_WIDTH, menuItems, movedTo, placeOfMenu } from './profile-model.js'
import { VIEW_AS_MODAL } from './view-as.js'

export default class CromboloProfileMenuElement extends UmbLitElement {
  static properties = {
    _person: { state: true },
    _open: { state: true },
    _at: { state: true },
  }

  constructor() {
    super()
    this._open = false
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (context) => {
      this.observe(
        context?.currentUser,
        (person) => {
          this._person = person
        },
        'crombolo-profile-menu',
      )
    })
    // Always on the page, so it hears of everyone's.
    this.consumeContext(UMB_MANAGEMENT_API_SERVER_EVENT_CONTEXT, (context) => {
      if (!context) return
      this.observe(
        context.byEventSourcesAndEventTypes(['Crombolo:People'], ['PictureChanged']),
        (event) => {
          if (event) pictures.changed(event.key)
        },
        'crombolo-pictures-changed',
      )
    })
  }

  connectedCallback() {
    super.connectedCallback()
    document.addEventListener('pointerdown', this.#outside)
    window.addEventListener('resize', this.#close)
  }

  disconnectedCallback() {
    document.removeEventListener('pointerdown', this.#outside)
    window.removeEventListener('resize', this.#close)
    super.disconnectedCallback()
  }

  #close = () => {
    this._open = false
  }

  #outside = (event) => {
    if (this._open && !event.composedPath().includes(this)) this.#close()
  }

  #button = () => this.renderRoot.querySelector('#picture')
  #items = () => [...this.renderRoot.querySelectorAll('[role="menuitem"]')]

  async #show(last = false) {
    const { right, bottom } = this.#button().getBoundingClientRect()
    this._at = { right: placeOfMenu(window.innerWidth, right), top: bottom + 8 }
    this._open = true
    await this.updateComplete
    this.#items()
      .at(last ? -1 : 0)
      ?.focus()
  }

  #onButtonKey(event) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    this.#show(event.key === 'ArrowUp')
  }

  #onMenuKey(event) {
    if (event.key === 'Tab') return this.#close()
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this.#button().focus()
      return this.#close()
    }
    const items = this.#items()
    const at = items.indexOf(this.renderRoot.activeElement)
    if (event.key === ' ') {
      event.preventDefault()
      return items[at]?.click()
    }
    const to = movedTo(event.key, at, items.length)
    if (to === undefined) return
    event.preventDefault()
    items[to].focus()
  }

  async #do(id) {
    this.#button().focus()
    this.#close()
    if (id === 'view-as')
      await umbOpenModal(this, VIEW_AS_MODAL, { modal: { type: 'sidebar', size: 'small' } }).catch(
        () => undefined,
      )
    if (id === 'sign-out') await (await this.getContext(UMB_AUTH_CONTEXT))?.signOut()
  }

  #item({ id, label, path, apart }) {
    const click = () => this.#do(id)
    return path
      ? html`<a role="menuitem" tabindex="-1" href=${path} @click=${click}>${label}</a>`
      : html`<button
          type="button"
          role="menuitem"
          tabindex="-1"
          class=${apart ? 'apart' : ''}
          @click=${click}
        >
          ${label}
        </button>`
  }

  #avatar(size) {
    const { unique: key, name } = this._person ?? {}
    return personIcon({ key, name }, size)
  }

  render() {
    const name = this._person?.name
    return html`<button
        id="picture"
        type="button"
        aria-label=${
          name
            ? this.localize.term('visuallyHiddenTexts_profileOptions', name, getInitials(name))
            : this.localize.term('visuallyHiddenTexts_profileOptionsDefault')
        }
        aria-haspopup="menu"
        aria-expanded=${this._open ? 'true' : 'false'}
        @click=${() => (this._open ? this.#close() : this.#show())}
        @keydown=${this.#onButtonKey}
      >
        ${this.#avatar(32)}
      </button>
      ${
        this._open
          ? html`<div class="panel" style=${`right:${this._at.right}px;top:${this._at.top}px;width:${MENU_WIDTH}px`}>
              <div class="who">${this.#avatar(44)}<strong>${name}</strong></div>
              <div role="menu" aria-labelledby="picture" @keydown=${this.#onMenuKey}>
                ${menuItems(this._person).map((item) => this.#item(item))}
              </div>
            </div>`
          : nothing
      }`
  }

  static styles = css`
    :host {
      display: inline-flex;
    }
    #picture {
      display: grid;
      place-items: center;
      min-width: 44px;
      min-height: 44px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: none;
      color: var(--uui-color-header-contrast-emphasis);
      font: inherit;
      font-size: 14px;
      cursor: pointer;
    }
    #picture:focus-visible {
      outline: 2px solid var(--uui-color-header-contrast-emphasis);
      outline-offset: -2px;
    }
    .panel {
      position: fixed;
      z-index: 1000;
      box-sizing: border-box;
      max-width: calc(100vw - 16px);
      overflow: hidden;
      border: 1px solid var(--uui-color-border);
      border-radius: 14px;
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      box-shadow: var(--uui-shadow-depth-3);
      font-size: 15px;
    }
    .who {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 18px;
      border-bottom: 1px solid var(--uui-color-divider);
      overflow-wrap: anywhere;
    }
    [role='menuitem'] {
      display: flex;
      align-items: center;
      box-sizing: border-box;
      width: 100%;
      min-height: 44px;
      padding: 0 18px;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
    }
    [role='menuitem'].apart {
      border-top: 1px solid var(--uui-color-divider);
    }
    [role='menuitem']:is(:hover, :focus-visible) {
      background: var(--uui-color-surface-emphasis);
    }
    [role='menuitem']:focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: -2px;
    }
  `
}

customElements.define('crombolo-profile-menu', CromboloProfileMenuElement)
