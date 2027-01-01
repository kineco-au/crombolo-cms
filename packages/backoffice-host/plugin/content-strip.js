/**
 * The menu under Site (story 289): Content, Media, Library, Components and Translation, for
 * whoever may open them, then the workspace switch and the language picker (story 581): what a workspace holds
 * (story 419), in the open workspace's colour. A row of its own under the header, shown
 * wherever one of them is open, and it keeps Content's tab marked while it shows.
 * A section a site or an extension declares (story 431) has its places here too. On the
 * live side (story 545) there is no workspace switch, and one line says that changes there
 * take effect at once and that pages, media and settings are changed on this site's side;
 * with Content and Media before it there (story 546), Media having no tab of its own.
 */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UMB_APP_LANGUAGE_CONTEXT } from '@umbraco-cms/backoffice/language'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import {
  activeItem,
  activeLiveItem,
  CHANGES,
  LIVE_CONTENT_SECTION,
  liveStripItems,
  movedAddress,
  stripItems,
  WORKSPACES,
} from './content-strip-items.js'
import { liveSiteState } from './live-site.js'
import { liveLine, sideOf } from './sides.js'
import { declaredSection, locate, screenPath } from './site-section-model.js'
import { workspacesApi } from './workspace-client.js'
import './language-picker.js'
import './workspace-switch.js'

const CONTENT = 'Umb.Section.Content'
const ROW_HEIGHT = '--crombolo-content-strip-height'

const pathHere = () => {
  const base = new URL(document.baseURI).pathname
  return location.pathname.startsWith(base) ? location.pathname.slice(base.length) : ''
}

const mark = (section) =>
  window.dispatchEvent(new CustomEvent('crombolo:mark-section', { detail: section }))

export default class CromboloContentStripElement extends UmbLitElement {
  static properties = {
    _items: { state: true },
    _active: { state: true },
    _declared: { state: true },
    _live: { state: true },
    _liveActive: { state: true },
    _liveItems: { state: true },
    /** Story 1349: the workspace's name is a field, in place of the switch. */
    _renaming: { state: true },
  }

  #user
  /** The sections a site or an extension declares, with places. */
  #sections = []
  /** Story 384: with workspaces on, the row shows for the switch whatever else it holds. */
  #workspaces = false
  /** Story 581: and for the language picker, on a site in more than one language. */
  #languages = false

  #follow = () => {
    this._live = sideOf(pathHere()) === 'live' && Boolean(liveSiteState.get())
    this._active = activeItem(pathHere())
    this._liveActive = this._live ? activeLiveItem(pathHere()) : undefined
    const at = locate(pathHere(), this.#sections)
    this._declared = at && at.section.places.length > 1 ? at : undefined
    this.#sync()
  }

  /** The header marks Content, and the back office makes room, only while the row shows. */
  #sync() {
    const shown = this.#shown()
    const live = this._liveActive && this._liveItems.length > 0 ? LIVE_CONTENT_SECTION : undefined
    mark(shown && !this._declared ? (this._live ? live : CONTENT) : undefined)
    if (shown) document.documentElement.style.setProperty(ROW_HEIGHT, '41px')
    else document.documentElement.style.removeProperty(ROW_HEIGHT)
  }

  #offer() {
    this._items = stripItems(this.#user, this.#workspaces || this.#languages)
    this._liveItems = liveStripItems(this.#user)
    this.#sync()
  }

  #shown() {
    if (this._declared || this._live) return true
    return (
      (this._items.length > 0 || this.#workspaces || this.#languages) && this._active !== undefined
    )
  }

  constructor() {
    super()
    this._items = []
    this._liveItems = []
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (current) => {
        this.#user = current
        this.#offer()
      })
    })
    this.consumeContext(UMB_APP_LANGUAGE_CONTEXT, (context) => {
      this.observe(
        context?.moreThanOneLanguage,
        (several) => {
          this.#languages = several === true
          this.#offer()
          this.requestUpdate()
        },
        'crombolo-several-languages',
      )
    })
    this.observe(umbExtensionsRegistry.byType('section'), (manifests) => {
      this.#sections = manifests.map(declaredSection).filter(Boolean)
      this.#follow()
    })
  }

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    workspacesApi.mine().then(
      (mine) => {
        this.#workspaces = mine.enabled === true
        this.#offer()
      },
      () => {},
    )
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    // A route the router settles on without a state change of its own, such as Home.
    window.addEventListener('navigationend', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener('navigationend', this.#follow)
    mark(undefined)
    document.documentElement.style.removeProperty(ROW_HEIGHT)
  }

  #liveLine() {
    const line = liveLine(liveSiteState.get()?.names)
    return html`<p class="live-line" data-mark="live-line">
      ${line.before}<a href=${new URL('', document.baseURI).pathname}>${line.here}</a>${line.after}
    </p>`
  }

  render() {
    if (!this.#shown()) return nothing
    const at = this._declared
    if (at)
      return html`<nav aria-label=${at.section.label} class=${this._live ? 'on-live' : ''}>
        ${at.section.places.map(
          (place) =>
            html`<a
              href=${new URL(screenPath(at.section, place, undefined, at.side), document.baseURI).pathname}
              aria-current=${place.alias === at.place.alias ? 'page' : 'false'}
              >${place.label}</a
            >`,
        )}
        ${this._live ? this.#liveLine() : nothing}
      </nav>`
    if (this._live && this._liveActive && this._liveItems.length > 0)
      return html`<nav aria-label="Content" class="on-live">
        ${this._liveItems.map(
          (item) =>
            html`<a
              href=${new URL(item.path, document.baseURI).pathname}
              aria-current=${item.label === this._liveActive ? 'page' : 'false'}
              >${item.label}</a
            >`,
        )}
        ${this.#liveLine()}
      </nav>`
    if (this._live) return html`<div class="live">${this.#liveLine()}</div>`
    return html`<nav aria-label="Content">
      ${this._items.map(
        (item) =>
          html`<a
            href=${new URL(item.path, document.baseURI).pathname}
            aria-current=${item.label === this._active ? 'page' : 'false'}
            >${item.label}</a
          >`,
      )}
      <span class="end"></span>
      ${
        this.#workspaces
          ? html`<span class="divider" role="separator" aria-orientation="vertical"></span
              ><a
                class="workspaces"
                href=${new URL(WORKSPACES.path, document.baseURI).pathname}
                aria-current=${this._active === WORKSPACES.label ? 'page' : 'false'}
                >${WORKSPACES.label}</a
              ><a
                class="workspaces"
                href=${new URL(CHANGES.path, document.baseURI).pathname}
                aria-current=${this._active === CHANGES.label ? 'page' : 'false'}
                >${CHANGES.label}</a
              ><crombolo-workspace-switch ?hidden=${this._renaming}></crombolo-workspace-switch
              ><crombolo-workspace-controls
                @crombolo-renaming=${({ detail }) => {
                  this._renaming = detail
                }}
              ></crombolo-workspace-controls>`
          : nothing
      }<crombolo-language-picker .place=${this._active} ?apart=${this.#workspaces}></crombolo-language-picker>
    </nav>`
  }

  static styles = css`
    nav,
    .live {
      box-sizing: border-box;
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      height: 41px;
      padding: 0 var(--uui-size-space-5);
      overflow-x: auto;
      background: var(--uui-color-surface);
      border-bottom: 1px solid var(--uui-color-border);
    }
    /* Workspaces sits at the right, set apart, with the controls and the switch it goes with. */
    .divider {
      flex: none;
      align-self: center;
      width: 1px;
      height: 20px;
      margin-right: var(--uui-size-space-2);
      background: var(--uui-color-border);
    }
    .end {
      flex: 1;
    }
    a {
      padding: var(--uui-size-space-1) var(--uui-size-space-3);
      white-space: nowrap;
      border-radius: var(--uui-border-radius);
      color: var(--uui-color-text);
      font-size: var(--uui-type-small-size);
      text-decoration: none;
    }
    a:hover {
      background: var(--uui-color-surface-emphasis);
    }
    nav.on-live,
    .live {
      background: var(--crombolo-live-line-background, var(--uui-color-surface));
      color: var(--crombolo-live-line-text, var(--uui-color-text));
    }
    .live-line {
      margin: 0 0 0 auto;
      font-size: var(--uui-type-small-size);
      white-space: nowrap;
    }
    .live > .live-line {
      margin-left: 0;
    }
    .live-line a {
      padding: 0;
      color: inherit;
      font-size: inherit;
      font-weight: 700;
      text-decoration: underline;
    }
    .live-line a:hover {
      background: none;
    }
    a[aria-current='page'] {
      background: var(--crombolo-terracotta-tint, var(--uui-color-surface-alt));
      font-weight: 700;
    }
  `
}

customElements.define('crombolo-content-strip', CromboloContentStripElement)

/** The section Umbraco calls Content: Site here, since Content is the tree beneath it. */
export const SITE_SECTION = 'Umb.Section.Content'
export const SITE_LABEL = 'Site'

/**
 * The Forms place is retired (story 542): an address people have of it opens a form's design
 * in Components, and its entries in the Inbox. Data is Custom tables (story 855), and a published
 * change is a page of Changes (story 1149).
 */
function addressMoved() {
  const moved = movedAddress(pathHere(), location.search)
  if (!moved) return
  const to = new URL(moved, document.baseURI)
  history.replaceState(null, '', `${to.pathname}${to.search}`)
}

/**
 * Loaded on its own so that the element the header draws is defined; and labels the
 * section Site, everything about the site, its tree of pages and files keeping Content.
 */
export const onInit = (_host, extensionRegistry) => {
  addressMoved()
  const section = extensionRegistry?.getByAlias(SITE_SECTION)
  if (!section || section.meta?.label === SITE_LABEL) return
  extensionRegistry.unregister(SITE_SECTION)
  extensionRegistry.register({ ...section, meta: { ...section.meta, label: SITE_LABEL } })
}
