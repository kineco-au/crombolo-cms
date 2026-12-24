/**
 * Story 770: what the Middleware row of Components opens: everything that runs around the site's
 * pages, by stage and in the order it runs, with the way a request goes; or the module, or the
 * new one, the address names (`middleware-module.js`).
 */
import { css, html, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { middlewareFiles, moveMiddleware, turnMiddleware } from './middleware-client.js'
import {
  byStage,
  inOrder,
  MIDDLEWARE,
  MIDDLEWARE_CHANGED,
  middlewareReadOnlyWords,
  STEPS,
  saysNotRun,
} from './middleware-model.js'
import './middleware-module.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

const RELOADS = ['crombolo:definitions-changed', MIDDLEWARE_CHANGED, WORKSPACE_CHOSEN]

const url = (path) => {
  const at = new URL(path, document.baseURI)
  return at.pathname + at.search
}

const FIXED = html`<uui-icon class="fixed" role="img" aria-label="Fixed" name="icon-lock"></uui-icon>`

export default class CromboloMiddlewareOverviewElement extends UmbLitElement {
  static properties = {
    _list: { state: true },
    _opened: { state: true },
    _problem: { state: true },
  }

  /** One change at a time; nothing is drawn as disabled meanwhile, which would lose the keyboard's place. */
  #busy = false

  #load = async () => {
    const list = await middlewareFiles.list()
    if (list.ok) this._list = list
  }

  #follow = () => {
    this._opened = MIDDLEWARE.openedAt(location.pathname, location.search)?.kind ?? this._opened
  }

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    this.#load()
    for (const event of RELOADS) window.addEventListener(event, this.#load)
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    for (const event of RELOADS) window.removeEventListener(event, this.#load)
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  /** A change to one; what is shown is what the site says after it, made or not. */
  async #send(change) {
    if (this.#busy) return
    this.#busy = true
    this._problem = undefined
    try {
      const result = await change()
      if (!result.ok) this._problem = result.message
      await this.#load()
      if (result.ok) window.dispatchEvent(new CustomEvent(MIDDLEWARE_CHANGED))
    } finally {
      this.#busy = false
    }
  }

  async #turn(event, one) {
    const toggle = event.target
    await this.#send(() => turnMiddleware(one.name, toggle.checked))
    // Refused, the list is as it was, so nothing else draws the switch back.
    toggle.checked = this._list.middleware.find(({ name }) => name === one.name)?.on ?? one.on
  }

  #move(one, direction) {
    const can = one[direction]
    return html`<uui-button
      compact
      look="outline"
      label=${`Move ${one.name} ${direction}`}
      ?disabled=${!can}
      @click=${() => this.#send(() => moveMiddleware(one.name, direction))}
      ><uui-icon name=${`icon-navigation-${direction}`}></uui-icon
    ></uui-button>`
  }

  #item(one) {
    const own = one.from.kind === 'site'
    return html`<li>
      <span class="name"
        >${
          own
            ? html`<a href=${url(MIDDLEWARE.moduleHref(one.from.module))}>${one.name}</a>`
            : html`<strong>${one.name}</strong>`
        }</span
      >
      <span class="matcher"
        >${
          one.matcher.length > 0
            ? one.matcher.map((path) => html`<code>${path}</code> `)
            : html`<span class="quiet">Every page</span>`
        }</span
      >
      <span class="from quiet">${own ? one.from.module : 'Site’s files'}</span>
      <span class="does">
        ${
          own
            ? html`${saysNotRun(one) ? html`<uui-tag color="warning">Not run</uui-tag>` : nothing}
                <uui-toggle
                  aria-label=${one.name}
                  .checked=${one.on}
                  ?disabled=${!this._list.switchable && !one.offInMain}
                  @change=${(event) => this.#turn(event, one)}
                ></uui-toggle>
                ${this._list.editable ? [this.#move(one, 'up'), this.#move(one, 'down')] : nothing}`
            : FIXED
        }
      </span>
    </li>`
  }

  render() {
    if (this._opened === 'module' || this._opened === 'new')
      return html`<crombolo-middleware-module></crombolo-middleware-module>`
    if (!this._list) return html`<div class="list"><uui-loader></uui-loader></div>`
    const { middleware, allOff, editable, readOnlyBecause } = this._list
    const words = middlewareReadOnlyWords(readOnlyBecause)
    return html`<div class="list">
      <header>
        <uui-icon name="icon-layers"></uui-icon>
        <h1>Middleware</h1>
        <uui-tag look="secondary">${inOrder(middleware.length)}</uui-tag>
        ${allOff ? html`<uui-tag color="warning">Turned off on the server</uui-tag>` : nothing}
        ${
          editable
            ? html`<uui-button
                class="create"
                color="default"
                look="outline"
                label="New middleware"
                @click=${() => window.history.pushState(null, '', url(MIDDLEWARE.newHref()))}
              ></uui-button>`
            : nothing
        }
      </header>
      ${words ? html`<uui-box class="read-only"><p role="status">${words}</p></uui-box>` : nothing}
      ${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
      <div class="columns">
        <div class="stages">
          ${middleware.length === 0 ? html`<p>There is no middleware yet.</p>` : nothing}
          ${byStage(this._list).map(
            ({ label, items }) => html`<section>
              <h2>${label}</h2>
              <ul aria-label=${label}>
                ${repeat(
                  items,
                  (one, n) => (one.from.kind === 'site' ? one.name : `config ${n}`),
                  (one) => this.#item(one),
                )}
              </ul>
            </section>`,
          )}
        </div>
        <aside>
          <h2 id="through">A request goes through</h2>
          <ol aria-labelledby="through">
            ${STEPS.map(
              ({ label, fixed }, n) => html`<li>
                <span class="number quiet">${n + 1}</span>
                <span class=${fixed ? 'step quiet' : 'step'}>${label}</span>
                ${fixed ? FIXED : nothing}
              </li>`,
            )}
          </ol>
        </aside>
      </div>
    </div>`
  }

  static styles = css`
    :host {
      display: block;
      height: 100%;
    }
    .list {
      padding: var(--uui-size-layout-1);
    }
    header {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-4);
      margin-bottom: var(--uui-size-space-4);
    }
    header uui-icon {
      color: var(--uui-color-interactive-emphasis);
    }
    h1 {
      margin: 0;
      font-size: var(--uui-type-h4-size);
      font-weight: 900;
      line-height: 1.4;
    }
    .create {
      margin-left: auto;
    }
    .read-only {
      margin-bottom: var(--uui-size-space-5);
    }
    .problem {
      color: var(--uui-color-danger-standalone);
      white-space: pre-line;
    }
    .columns {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: var(--uui-size-space-5);
    }
    .stages {
      flex: 1 1 480px;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-4);
    }
    h2 {
      margin: 0 0 var(--uui-size-space-2);
      font-size: var(--uui-type-default-size);
    }
    ul,
    ol {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    ul,
    aside {
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-4);
      min-height: 50px;
      padding: 0 var(--uui-size-space-5);
      border-bottom: 1px solid var(--uui-color-border);
    }
    li:last-child {
      border-bottom: 0;
    }
    .name {
      flex: 0 0 150px;
      overflow-wrap: anywhere;
    }
    .matcher {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .from {
      flex: 0 0 104px;
      overflow-wrap: anywhere;
      font-size: var(--uui-type-small-size);
    }
    .does {
      flex: 0 0 224px;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: var(--uui-size-space-2);
    }
    a {
      color: var(--uui-color-interactive-emphasis);
      font-weight: 700;
      text-decoration: none;
    }
    code {
      font-weight: 700;
    }
    .quiet,
    .fixed {
      color: var(--uui-color-text-alt);
    }
    aside {
      flex: 0 0 250px;
      overflow: hidden;
    }
    aside h2 {
      margin: 0;
      padding: var(--uui-size-space-3) var(--uui-size-space-5);
      background: var(--uui-box-header-background, var(--uui-color-surface-alt));
      color: var(--uui-box-header-color, var(--uui-color-text));
    }
    aside li {
      min-height: 40px;
      gap: var(--uui-size-space-3);
    }
    .number {
      width: 18px;
      font-size: var(--uui-type-small-size);
    }
    .step {
      flex: 1;
      font-weight: 700;
    }
    .step.quiet {
      font-weight: 400;
    }
  `
}

if (!customElements.get('crombolo-middleware-overview'))
  customElements.define('crombolo-middleware-overview', CromboloMiddlewareOverviewElement)
