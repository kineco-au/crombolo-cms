/**
 * Story 770: what the Middleware row of Components opens: everything that runs around the site's
 * pages, by stage and in the order it runs, with the way a request goes; or the module, or the
 * new one, the address names (`middleware-module.js`).
 */
import { css, html, live, nothing, repeat } from '@umbraco-cms/backoffice/external/lit'
import { editButton } from './main-own-screens.js'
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
import { url } from './module-editor.js'
import { CromboloModuleOverviewElement } from './module-overview.js'
import { SwitchPresses } from './switch-presses.js'

const FIXED = html`<uui-icon class="fixed" role="img" aria-label="Fixed" name="icon-lock"></uui-icon>`

const ROW = {
  label: 'Middleware',
  icon: 'icon-layers',
  making: 'New middleware',
  editor: html`<crombolo-middleware-module></crombolo-middleware-module>`,
  changed: MIDDLEWARE_CHANGED,
  at: MIDDLEWARE,
  files: middlewareFiles,
  items: ({ middleware }) => middleware,
  count: inOrder,
  readOnlyWords: middlewareReadOnlyWords,
  tag: ({ allOff }) =>
    allOff ? html`<uui-tag color="warning">Turned off on the server</uui-tag>` : nothing,
}

export default class CromboloMiddlewareOverviewElement extends CromboloModuleOverviewElement {
  get row() {
    return ROW
  }

  static properties = {
    _problem: { state: true },
  }

  /** One change at a time; nothing is drawn as disabled meanwhile, which would lose the keyboard's place. */
  #busy = false
  #sent = Promise.resolve()

  #presses = new SwitchPresses(
    async (name, on) => {
      await this.#sent.catch(() => {})
      await this.#send(() => turnMiddleware(name, on))
    },
    () => this.requestUpdate(),
  )

  /** A change to one; what is shown is what the site says after it, made or not. */
  #send(change) {
    if (!this.#busy) this.#sent = this.#make(change)
    return this.#sent
  }

  async #make(change) {
    this.#busy = true
    this._problem = undefined
    try {
      const result = await change()
      if (!result.ok) this._problem = result.message
      await this.load()
      if (result.ok) window.dispatchEvent(new CustomEvent(MIDDLEWARE_CHANGED))
    } finally {
      this.#busy = false
    }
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
                  .checked=${live(this.#presses.shown(one.name, one.on))}
                  ?disabled=${!this._list.switchable && !one.offInMain}
                  @change=${(event) => this.#presses.press(one.name, event.target.checked)}
                ></uui-toggle>
                ${this._list.editable && !this._main?.readOnly ? [this.#move(one, 'up'), this.#move(one, 'down')] : nothing}`
            : FIXED
        }
      </span>
    </li>`
  }

  /** What is arranged here is arranged in a workspace; turning one off changes no file, so is Main's. */
  headerButton() {
    return editButton(this._main, { kind: 'types', named: ROW.label, placement: 'bottom-end' })
  }

  rows(middleware) {
    return html`${this._problem ? html`<p class="problem" role="alert">${this._problem}</p>` : nothing}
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
      </div>`
  }

  static styles = [
    CromboloModuleOverviewElement.styles,
    css`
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
    `,
  ]
}

if (!customElements.get('crombolo-middleware-overview'))
  customElements.define('crombolo-middleware-overview', CromboloMiddlewareOverviewElement)
