/**
 * The switcher beside the logo (story 545): this site and the live site, each a link, the
 * current one marked, the live one carrying the state last learned of it and how many entries
 * wait there (story 547), and between them an extension's label and link where one gives it.
 * After this site's name, a badge where a host says it needs attention (story 830). Shown only
 * to someone who may open a section on the live side. Defined by `live-site.js` where a site
 * names its live site.
 */
import { UMB_CURRENT_USER_CONTEXT } from '@umbraco-cms/backoffice/current-user'
import { umbExtensionsRegistry } from '@umbraco-cms/backoffice/extension-registry'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { linkTarget } from './extension-screen-model.js'
import { liveSiteState } from './live-site.js'
import {
  attentionBadge,
  backOfficeBase,
  below,
  forwardedPath,
  holds,
  liveMark,
  sidedSections,
  sideOf,
  stateWords,
  switchPaths,
} from './sides.js'

export default class CromboloSideSwitcherElement extends UmbLitElement {
  static properties = {
    _answer: { state: true },
    _side: { state: true },
    _paths: { state: true },
  }

  #sections = []
  #allowed = []
  #may = holds(undefined)
  #last = {}
  #stop

  #follow = () => {
    const path = below(location.pathname, backOfficeBase())
    this._side = sideOf(path)
    // An address on its way to the live side is not where the person was on this one.
    if (path && !forwardedPath(path, this.#sections))
      this.#last = { ...this.#last, [this._side]: path }
    this.#offer()
  }

  #offer() {
    this._paths = switchPaths({
      sections: this.#sections,
      allowed: this.#allowed,
      may: this.#may,
      last: this.#last,
    })
  }

  constructor() {
    super()
    this._answer = liveSiteState.get()
    this._side = 'here'
    this.consumeContext(UMB_CURRENT_USER_CONTEXT, (user) => {
      this.observe(user?.currentUser, (person) => {
        this.#allowed = person?.allowedSections ?? []
        this.#may = holds(person)
        this.#offer()
      })
    })
    // Sections registered in code (Members) take their side from `cromboloSectionSide` entries.
    this.observe(umbExtensionsRegistry.extensions, (extensions) => {
      this.#sections = sidedSections(extensions)
      this.#offer()
    })
  }

  connectedCallback() {
    super.connectedCallback()
    this.#stop = liveSiteState.subscribe((answer) => {
      this._answer = answer
    })
    this.#follow()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    window.addEventListener('navigationend', this.#follow)
  }

  disconnectedCallback() {
    this.#stop?.()
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener('navigationend', this.#follow)
    super.disconnectedCallback()
  }

  #href(path) {
    return new URL(path, document.baseURI).pathname
  }

  render() {
    const answer = this._answer
    const paths = this._paths
    if (!answer?.names || !paths) return nothing
    const words = stateWords(answer.state)
    const mark = liveMark(answer)
    const between = answer.between
    const betweenHref = between ? linkTarget(between.href, backOfficeBase()) : undefined
    const badge = attentionBadge(answer, (href) => linkTarget(href, backOfficeBase()))
    const onHere = this._side === 'here'
    const here = html`<a
      class="name"
      href=${this.#href(paths.here)}
      aria-current=${onHere ? 'page' : 'false'}
      >${answer.names.here}</a
    >`
    return html`<nav aria-label="Sites" data-mark="side-switcher">
      ${
        badge
          ? html`<span class="here" role="group" aria-label=${badge.said} ?data-current=${onHere}
              >${here}<a
                class="attention"
                data-mark="site-attention"
                href=${badge.href}
                title=${badge.label}
                >${badge.label}</a
              ></span
            >`
          : here
      }
      <span class="visually-hidden" role="status" aria-relevant="additions removals text"
        >${badge?.said ?? ''}</span
      >
      ${
        betweenHref && between?.label
          ? html`<a class="between" href=${betweenHref}>${between.label}</a>`
          : nothing
      }
      <a href=${this.#href(paths.live)} aria-current=${this._side === 'live' ? 'page' : 'false'}
        >${answer.names.live}${
          words
            ? html`<span class="state" data-state=${answer.state}
                ><span class="mark" aria-hidden="true"></span>${words}</span
              >`
            : nothing
        }${
          mark
            ? html`<span class="count" data-mark="live-to-review" title=${mark.label}
                ><span aria-hidden="true">${mark.count}</span
                ><span class="visually-hidden">${mark.label}</span></span
              >`
            : nothing
        }</a
      >
    </nav>`
  }

  static styles = css`
    :host {
      display: block;
      flex: 0 1 auto;
      min-width: 0;
      margin: 0 var(--uui-size-space-5);
    }
    nav {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: var(--uui-size-space-1);
      padding: 3px;
      border-radius: var(--uui-border-radius);
      box-shadow: inset 0 0 0 1px var(--crombolo-header-line, transparent);
    }
    a {
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
      border-radius: var(--uui-border-radius);
      color: var(--uui-color-header-contrast);
      font-size: var(--uui-type-small-size);
      text-decoration: none;
      white-space: nowrap;
      flex: none;
    }
    a:hover {
      color: var(--uui-color-header-contrast-emphasis);
    }
    a[aria-current='page'] {
      color: var(--crombolo-header-current-text, var(--uui-color-header-contrast-emphasis));
      box-shadow: inset 0 0 0 2px var(--crombolo-header-current, currentColor);
      font-weight: 700;
    }
    .here {
      display: inline-flex;
      align-items: center;
      flex: 0 1 auto;
      min-width: 0;
      border-radius: var(--uui-border-radius);
    }
    .here[data-current] {
      box-shadow: inset 0 0 0 2px var(--crombolo-header-current, currentColor);
    }
    .here a[aria-current='page'] {
      box-shadow: none;
    }
    .here .name {
      padding-right: 8px;
    }
    .attention,
    .attention:hover {
      display: block;
      flex: 0 1 auto;
      min-width: 0;
      margin-right: 8px;
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--crombolo-side-attention);
      color: var(--crombolo-side-attention-text);
      box-shadow: inset 0 0 0 2px var(--crombolo-side-attention-line, transparent);
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .between {
      font-size: var(--uui-type-small-size);
      text-decoration: underline;
    }
    .state {
      display: inline-flex;
      align-items: center;
      gap: var(--uui-size-space-1);
      font-weight: 400;
    }
    .mark {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      box-shadow: 0 0 0 1px currentColor;
      background: var(--crombolo-side-mark-away, #d4483a);
    }
    .count {
      min-width: 1.5em;
      padding: 0 var(--uui-size-space-1);
      border-radius: 1em;
      background: var(--uui-color-header-contrast-emphasis);
      color: var(--uui-color-header-surface);
      font-weight: 700;
      line-height: 1.5em;
      text-align: center;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    [data-state='answering'] .mark {
      background: var(--crombolo-side-mark-answering, #3f9a4a);
    }
  `
}

customElements.define('crombolo-side-switcher', CromboloSideSwitcherElement)
