/**
 * Settings → Analytics (story 602): Connections, a section for each tool the site has, with its
 * IDs and the environment variable its key comes from; and Counting, the tool that counts visits
 * for every website, when it starts, and with several websites which are counted. A key is never
 * typed here. Every change is audited.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import {
  checkConnection,
  readSetup,
  saveConnection,
  saveCounting,
  statusChanged,
} from './analytics-client.js'
import {
  connectionBodyOf,
  connectionDraftOf,
  countableTools,
  countingBodyOf,
  countingDraftOf,
  keyMark,
  startsSays,
  websiteLabel,
} from './analytics-model.js'
import { ask } from './ask.js'
import { settingsTabStyles, TAB_GAP } from './settings-tabs.js'

export const ANALYTICS_TABS = [
  { id: 'connections', label: 'Connections' },
  { id: 'counting', label: 'Counting' },
]

export default class CromboloAnalyticsSettingsElement extends UmbLitElement {
  static properties = {
    _tab: { state: true },
    _view: { state: true },
    _drafts: { state: true },
    _counting: { state: true },
    _said: { state: true },
    _busy: { state: true },
  }

  constructor() {
    super()
    this._tab = 'connections'
    this._drafts = {}
    this._said = {}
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
      this._said = { page: { problem: true, text: error.message } }
    }
  }

  #show(view) {
    this._view = view
    this._drafts = Object.fromEntries(view.tools.map((t) => [t.id, connectionDraftOf(t)]))
    this._counting = countingDraftOf(view)
  }

  /** Runs a change, saying what came of it in the section it was made in. */
  async #run(where, work) {
    this._busy = true
    this._said = { ...this._said, [where]: undefined }
    try {
      const said = await work()
      this._said = { ...this._said, [where]: said }
    } catch (error) {
      this._said = { ...this._said, [where]: { problem: true, text: error.message } }
    } finally {
      this._busy = false
    }
  }

  async #save(tool) {
    const body = connectionBodyOf(this._drafts[tool.id])
    if (Object.keys(body.values).length === 0 && tool.setUp) {
      const sure = await ask(this, {
        headline: `Disconnect ${tool.name}?`,
        content: this._view.counting?.id === tool.id ? 'Pages stop counting visits.' : undefined,
        confirmLabel: 'Disconnect',
      })
      if (!sure) return
    }
    await this.#run(tool.id, async () => {
      this.#show(await saveConnection(tool.id, body))
      statusChanged()
      return { text: 'Saved.' }
    })
  }

  #check(tool) {
    return this.#run(tool.id, async () => {
      const checked = await checkConnection(tool.id)
      this.#show(await readSetup())
      return { problem: !checked.ok, text: checked.message }
    })
  }

  #saveCounting() {
    return this.#run('counting', async () => {
      this.#show(await saveCounting(countingBodyOf(this._counting, this._view)))
      statusChanged()
      return { text: 'Saved.' }
    })
  }

  #said(where) {
    const said = this._said[where]
    if (!said) return nothing
    return said.problem
      ? html`<p class="problem" role="alert">
          <uui-icon name="icon-alert"></uui-icon><span>${said.text}</span>
        </p>`
      : html`<p class="done" role="status">${said.text}</p>`
  }

  #field(tool, field) {
    const id = `${tool.id}-${field.id}`
    return html`<div class="row">
      <uui-label class="label" for=${id}>${field.label}</uui-label>
      <uui-input
        id=${id}
        class="value"
        label=${field.label}
        type="text"
        placeholder=${field.placeholder ?? ''}
        .value=${this._drafts[tool.id]?.[field.id] ?? ''}
        @input=${(event) =>
          (this._drafts = {
            ...this._drafts,
            [tool.id]: { ...this._drafts[tool.id], [field.id]: event.target.value },
          })}
      ></uui-input>
    </div>`
  }

  /** The tool's key: never typed here, only its variable, marked set, refused or not set. */
  #key(tool) {
    const mark = keyMark(tool)
    if (!mark) return nothing
    const { label, variable } = tool.secret
    return html`<div class="row">
      <span class="label">${label}</span>
      <span class="value key ${mark}">
        ${
          mark === 'unset'
            ? html`Not set`
            : html`<span
                class="dot"
                role="img"
                aria-label=${mark === 'set' ? 'Connected' : 'Refused'}
              ></span>`
        }
        <code>${variable}</code>
      </span>
    </div>`
  }

  #connection(tool) {
    return html`<uui-box headline=${tool.name}>
      <uui-tag
        slot="header-actions"
        look="primary"
        color=${tool.connected ? 'positive' : 'danger'}
      >
        <uui-icon name=${tool.connected ? 'icon-check' : 'icon-wrong'}></uui-icon>
        ${tool.connected ? 'Connected' : 'Not connected'}
      </uui-tag>
      ${
        tool.refused
          ? html`<p class="refused" role="alert">
              <uui-icon name="icon-alert"></uui-icon><span>${tool.refused.message}</span>
            </p>`
          : nothing
      }
      ${tool.fields.map((field) => this.#field(tool, field))} ${this.#key(tool)}
      ${this.#said(tool.id)}
      <div class="actions">
        <uui-button
          look="primary"
          label="Save"
          ?disabled=${this._busy}
          @click=${() => this.#save(tool)}
        ></uui-button>
        <uui-button
          look="secondary"
          label="Check"
          ?disabled=${this._busy || !tool.setUp}
          @click=${() => this.#check(tool)}
        ></uui-button>
      </div>
    </uui-box>`
  }

  #countingTab() {
    const view = this._view
    const tools = countableTools(view)
    const options = [
      ...(this._counting.tool ? [] : [{ name: '', value: '', selected: true }]),
      ...tools.map((t) => ({ name: t.name, value: t.id, selected: t.id === this._counting.tool })),
    ]
    return html`<uui-box headline="Visits">
      <div class="row">
        <uui-label class="label" for="counting-tool">Counts visits with</uui-label>
        <uui-select
          id="counting-tool"
          label="Counts visits with"
          .options=${options}
          ?disabled=${tools.length === 0}
          @change=${(event) => (this._counting = { ...this._counting, tool: event.target.value })}
        ></uui-select>
      </div>
      <div class="row">
        <span class="label">Starts</span><span class="value">${startsSays(view.consent)}</span>
      </div>
      ${
        view.websites.length > 1
          ? html`<div class="row top">
              <span class="label">Websites</span>
              <div class="value websites">
                ${view.websites.map(
                  (w) => html`<uui-checkbox
                    label=${websiteLabel(w)}
                    ?checked=${this._counting.websites[w.key]}
                    @change=${(event) =>
                      (this._counting = {
                        ...this._counting,
                        websites: { ...this._counting.websites, [w.key]: event.target.checked },
                      })}
                  ></uui-checkbox>`,
                )}
              </div>
            </div>`
          : nothing
      }
      ${this.#said('counting')}
      <div class="actions">
        <uui-button
          look="primary"
          label="Save"
          ?disabled=${this._busy}
          @click=${() => this.#saveCounting()}
        ></uui-button>
      </div>
    </uui-box>`
  }

  render() {
    const view = this._view
    if (!view) return this._said.page ? this.#said('page') : html`<uui-loader></uui-loader>`
    if (view.tools.length === 0)
      return html`<div class="panel">
        <uui-box headline="Analytics">
          <p>This site has no analytics tool.</p>
          <p>To add one, name it as <code>analytics</code> in the site's <code>crombolo.config.ts</code>.</p>
        </uui-box>
      </div>`
    return html`<uui-tab-group style=${TAB_GAP}>
        ${ANALYTICS_TABS.map(
          (tab) => html`<uui-tab
            label=${tab.label}
            ?active=${this._tab === tab.id}
            @click=${() => {
              this._tab = tab.id
            }}
            >${tab.label}</uui-tab
          >`,
        )}
      </uui-tab-group>
      <div class="panel">
        ${
          this._tab === 'counting'
            ? this.#countingTab()
            : view.tools.map((tool) => this.#connection(tool))
        }
      </div>`
  }

  static styles = [
    settingsTabStyles,
    css`
      :host {
        display: block;
      }
      .panel {
        padding: var(--uui-size-layout-1);
        max-width: 72rem;
      }
      uui-box + uui-box {
        margin-top: var(--uui-size-space-5);
      }
      uui-tag uui-icon {
        margin-right: var(--uui-size-space-1);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--uui-size-space-1) var(--uui-size-space-5);
        padding: var(--uui-size-space-3) 0;
      }
      .row.top {
        align-items: flex-start;
      }
      .label {
        flex: 0 1 12rem;
        font-weight: 700;
      }
      .value {
        flex: 1 1 18rem;
      }
      uui-select {
        min-width: 14rem;
      }
      .key {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--uui-size-space-2);
      }
      .dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex: none;
      }
      .key.set .dot {
        background: var(--uui-color-positive-standalone);
      }
      .key.refused .dot {
        background: var(--uui-color-danger-standalone);
      }
      .key.set code {
        color: var(--uui-color-positive-standalone);
      }
      .key.refused code {
        color: var(--uui-color-danger-standalone);
      }
      code {
        font-family: var(--uui-font-monospace, monospace);
        padding: 0.1em 0.5em;
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-surface-alt);
      }
      .websites {
        display: flex;
        flex-direction: column;
      }
      .websites uui-checkbox {
        padding: var(--uui-size-space-2) 0;
        border-bottom: 1px solid var(--uui-color-divider);
      }
      .websites uui-checkbox:last-child {
        border-bottom: none;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--uui-size-space-2);
        margin-top: var(--uui-size-space-4);
      }
      .refused {
        display: flex;
        align-items: center;
        gap: var(--uui-size-space-2);
        margin-top: 0;
        padding: var(--uui-size-space-3) var(--uui-size-space-4);
        border-radius: var(--uui-border-radius);
        background: var(--uui-color-warning);
        color: var(--uui-color-warning-contrast);
      }
      .problem {
        display: flex;
        align-items: center;
        gap: var(--uui-size-space-2);
        font-weight: 700;
        color: var(--uui-color-danger-standalone);
      }
      .done {
        font-weight: 700;
      }
    `,
  ]
}

customElements.define('crombolo-analytics-settings', CromboloAnalyticsSettingsElement)

export { CromboloAnalyticsSettingsElement as element }
