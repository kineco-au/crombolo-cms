/**
 * Settings → Analytics (story 602): the tool that counts visits, its setup, whether its key is
 * set in the environment, and with several websites how each counts. A setup the site's
 * configuration or environment gives is shown and checked, not changed. Every change is audited.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { checkSetup, clearSetup, readSetup, saveSetup, statusChanged } from './analytics-client.js'
import {
  bodyOf,
  draftOf,
  setInSays,
  startsSays,
  websiteChanges,
  websitesDraftOf,
} from './analytics-model.js'
import { ask } from './ask.js'

export default class CromboloAnalyticsSettingsElement extends UmbLitElement {
  static properties = {
    _view: { state: true },
    _draft: { state: true },
    _websites: { state: true },
    _said: { state: true },
    _websitesSaid: { state: true },
    _busy: { state: true },
  }

  constructor() {
    super()
    this._said = undefined
    this._websitesSaid = undefined
    this._busy = false
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
  }

  async #load() {
    try {
      this.#show(await readSetup())
    } catch (error) {
      this._said = { problem: true, text: error.message }
    }
  }

  #show(view) {
    this._view = view
    this._draft = draftOf(view)
    this._websites = websitesDraftOf(view)
  }

  async #run(work) {
    this._busy = true
    this._said = undefined
    try {
      this._said = await work()
    } catch (error) {
      this._said = { problem: true, text: error.message }
    } finally {
      this._busy = false
    }
  }

  #save() {
    return this.#run(async () => {
      this.#show(await saveSetup(bodyOf(this._draft)))
      statusChanged()
      return { text: 'Saved.' }
    })
  }

  #check() {
    return this.#run(async () => {
      const checked = await checkSetup()
      return { problem: !checked.ok, text: checked.message }
    })
  }

  async #remove() {
    const sure = await ask(this, {
      headline: 'Remove the analytics setup?',
      content: 'Pages stop counting visits.',
      confirmLabel: 'Remove',
    })
    if (!sure) return
    await this.#run(async () => {
      this.#show(await clearSetup())
      statusChanged()
      return { text: 'Removed.' }
    })
  }

  #pick(tool) {
    this._draft = draftOf(this._view, tool)
  }

  async #saveWebsites() {
    this._busy = true
    this._websitesSaid = undefined
    try {
      const changes = websiteChanges(
        this._websites,
        websitesDraftOf(this._view),
        this._view.tool.id,
      )
      for (const change of changes)
        if (change.clear) await clearSetup(change.website)
        else await saveSetup(change.body, change.website)
      this.#show(await readSetup())
      statusChanged()
      this._websitesSaid = { text: 'Saved.' }
    } catch (error) {
      this._websitesSaid = { problem: true, text: error.message }
      this._websites = [...this._websites]
    } finally {
      this._busy = false
    }
  }

  #website(index, change) {
    this._websites = this._websites.map((w, i) => (i === index ? { ...w, ...change } : w))
  }

  #field(field, fixed) {
    return html`<div class="row">
      <uui-label class="label" for=${field.id}>${field.label}</uui-label>
      <div class="value">
        <uui-input
          id=${field.id}
          label=${field.label}
          type="text"
          placeholder=${field.placeholder ?? ''}
          ?readonly=${fixed}
          .value=${this._draft.values[field.id] ?? ''}
          @input=${(event) =>
            (this._draft = {
              ...this._draft,
              values: { ...this._draft.values, [field.id]: event.target.value },
            })}
        ></uui-input>
        ${fixed ? html`<small>${setInSays(view.source)}</small>` : nothing}
      </div>
    </div>`
  }

  /** The tool's secret: never typed here, only said to be set in the environment, or not. */
  #secret(secret) {
    if (!secret) return nothing
    return html`<div class="row">
      <span class="label">${secret.label}</span>
      <span class="secret">
        ${
          secret.set
            ? html`Set in the environment`
            : html`<uui-icon name="icon-alert" class="warn"></uui-icon>Not set`
        }
        <code>${secret.variable}</code>
      </span>
    </div>`
  }

  #said(said = this._said) {
    if (!said) return nothing
    return said.problem
      ? html`<p class="problem" role="alert">
          <uui-icon name="icon-alert"></uui-icon><span>${said.text}</span>
        </p>`
      : html`<p class="done" role="status">${said.text}</p>`
  }

  #actions(fixed, setUp) {
    return html`<div class="actions">
      ${
        fixed
          ? nothing
          : html`<uui-button
              look="primary"
              label="Save"
              ?disabled=${this._busy}
              @click=${() => this.#save()}
            ></uui-button>`
      }
      <uui-button
        look="outline"
        label="Check"
        ?disabled=${this._busy || !setUp}
        @click=${() => this.#check()}
      ></uui-button>
      ${
        setUp && !fixed
          ? html`<uui-button
              look="outline"
              color="danger"
              label="Remove"
              ?disabled=${this._busy}
              @click=${() => this.#remove()}
            ></uui-button>`
          : nothing
      }
    </div>`
  }

  #setUp() {
    const view = this._view
    const fixed = view.source === 'config' || view.source === 'environment'
    const tool = view.tools.find((t) => t.id === view.tool.id)
    return html`<uui-box headline=${view.tool.name}>
        ${
          this._said?.problem
            ? this.#said()
            : html`<p class="connected"><uui-icon name="icon-check"></uui-icon>Connected</p>
                ${this.#said()}`
        }
        ${tool.fields.map((field) => this.#field(field, fixed))} ${this.#secret(view.secret)}
        ${this.#actions(fixed, true)}
      </uui-box>
      <uui-box headline="On the site">
        <div class="row"><span class="label">Starts</span><span>${startsSays(view.consent)}</span></div>
        ${
          view.origins.length
            ? html`<div class="row">
                <span class="label">Address to allow</span><span>${view.origins.join(', ')}</span>
              </div>`
            : nothing
        }
      </uui-box>
      ${this.#websitesBox()}`
  }

  /** With more than one website: how each counts. */
  #websitesBox() {
    const websites = this._websites ?? []
    if (websites.length < 2) return nothing
    return html`<uui-box headline="Websites">
      ${websites.map(
        (w, i) => html`<div class="website">
          <label class="label" for=${`website-${i}`}>${w.label}</label>
          <select
            id=${`website-${i}`}
            .value=${w.counts}
            @change=${(event) => this.#website(i, { counts: event.target.value })}
          >
            <option value="everything" ?selected=${w.counts === 'everything'}>
              Same as every website
            </option>
            <option value="own" ?selected=${w.counts === 'own'}>Its own</option>
            <option value="off" ?selected=${w.counts === 'off'}>Count nothing</option>
          </select>
          ${
            w.counts === 'own'
              ? html`<label for=${`website-site-${i}`} class="own">Site</label>
                  <uui-input
                    id=${`website-site-${i}`}
                    label="Site"
                    .value=${w.site}
                    @input=${(event) => this.#website(i, { site: event.target.value })}
                  ></uui-input>`
              : nothing
          }
        </div>`,
      )}
      ${this.#said(this._websitesSaid)}
      <div class="actions">
        <uui-button
          look="primary"
          label="Save"
          ?disabled=${this._busy}
          @click=${() => this.#saveWebsites()}
        ></uui-button>
      </div>
    </uui-box>`
  }

  #choose() {
    const view = this._view
    const tool = view.tools.find((t) => t.id === this._draft.tool)
    return html`<uui-box headline="Tool">
      <div class="tools" role="radiogroup" aria-label="Tool">
        ${view.tools.map(
          (t) => html`<label class=${t.id === this._draft.tool ? 'tool on' : 'tool'}>
            <input
              type="radio"
              name="tool"
              .checked=${t.id === this._draft.tool}
              @change=${() => this.#pick(t.id)}
            />${t.name}
          </label>`,
        )}
      </div>
      ${this.#said()} ${(tool?.fields ?? []).map((field) => this.#field(field, false))}
      ${this.#secret(tool?.secret)} ${this.#actions(false, false)}
    </uui-box>`
  }

  render() {
    const view = this._view
    if (!view) return this._said ? this.#said() : html`<uui-loader></uui-loader>`
    return html`<h1>Analytics</h1>
      <p class="lead">The tool that counts visits to this site</p>
      ${
        view.tools.length === 0
          ? html`<uui-box headline="Analytics">
              <p>This site has no analytics tool.</p>
              <p>To add one, name it as <code>analytics</code> in the site's <code>crombolo.config.ts</code>.</p>
            </uui-box>`
          : view.tool
            ? this.#setUp()
            : this.#choose()
      }`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
      max-width: 72rem;
    }
    h1 {
      margin: 0 0 var(--uui-size-space-2);
      font-size: var(--uui-type-h3-size);
    }
    .lead {
      margin: 0 0 var(--uui-size-space-5);
      color: var(--uui-color-text-alt);
    }
    uui-box + uui-box {
      margin-top: var(--uui-size-space-5);
    }
    .tools {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-3);
      margin-bottom: var(--uui-size-space-4);
    }
    .tool {
      flex: 1 1 12rem;
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      min-height: 3rem;
      padding: var(--uui-size-space-2) var(--uui-size-space-4);
      border: 2px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
      font-weight: 700;
      cursor: pointer;
    }
    .tool.on {
      border-color: var(--uui-color-selected);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-1) var(--uui-size-space-5);
      padding: var(--uui-size-space-3) 0;
    }
    .label {
      flex: 0 1 12rem;
      font-weight: 700;
    }
    .value {
      flex: 1 1 18rem;
      display: flex;
      flex-direction: column;
      gap: var(--uui-size-space-1);
    }
    .row > span:not(.label) {
      flex: 1 1 18rem;
    }
    uui-input {
      width: 100%;
    }
    small {
      color: var(--uui-color-text-alt);
    }
    .connected {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      margin-top: 0;
      font-weight: 700;
    }
    .connected uui-icon {
      color: var(--uui-color-positive-standalone);
    }
    .note {
      color: var(--uui-color-text-alt);
    }
    .secret {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-2);
    }
    .warn {
      color: var(--uui-color-warning-standalone, var(--uui-color-warning));
    }
    code {
      font-family: var(--uui-font-monospace, monospace);
      padding: 0.1em 0.5em;
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface-alt);
    }
    .website {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-2) var(--uui-size-space-4);
      padding: var(--uui-size-space-3) 0;
      border-bottom: 1px solid var(--uui-color-divider);
    }
    .website:last-of-type {
      border-bottom: none;
    }
    .website .label {
      flex: 0 1 14rem;
    }
    .website select {
      min-height: 2.5rem;
      padding: 0 var(--uui-size-space-3);
      border: 1px solid var(--uui-color-border-standalone);
      border-radius: var(--uui-border-radius);
      background: var(--uui-color-surface);
      color: var(--uui-color-text);
      font: inherit;
    }
    .website .own {
      font-weight: 700;
    }
    .website uui-input {
      flex: 1 1 12rem;
      width: auto;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--uui-size-space-2);
      margin-top: var(--uui-size-space-4);
    }
    .problem {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
      margin-top: 0;
      font-weight: 700;
      color: var(--uui-color-danger-standalone);
    }
    .done {
      font-weight: 700;
    }
  `
}

customElements.define('crombolo-analytics-settings', CromboloAnalyticsSettingsElement)

export { CromboloAnalyticsSettingsElement as element }
