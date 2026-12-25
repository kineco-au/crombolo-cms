/**
 * A page's Analytics tab (story 602): its views and visitors for a period against the one before,
 * by day, where visitors came from and their devices, for one language or all. Loaded once the
 * page has opened, so a slow tool never holds the page up.
 */
import { UMB_DOCUMENT_WORKSPACE_CONTEXT } from '@umbraco-cms/backoffice/document'
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { readPage } from './analytics-client.js'
import {
  addressesSays,
  addressSays,
  askedSays,
  chartOf,
  languageName,
  needsSays,
  PERIODS,
  problemSays,
  sharesOf,
  statsOf,
  untilSays,
} from './analytics-model.js'

export default class CromboloAnalyticsTabElement extends UmbLitElement {
  static properties = {
    _days: { state: true },
    _culture: { state: true },
    _found: { state: true },
    _message: { state: true },
    _read: { state: true },
  }

  #key
  #latest = 0

  constructor() {
    super()
    this._days = 30
    this._culture = ''
    this._read = ''
    this.consumeContext(UMB_DOCUMENT_WORKSPACE_CONTEXT, (context) => {
      if (!context) return
      this.observe(context.unique, (unique) => {
        if (!unique || unique === this.#key) return
        this.#key = unique
        this.#load()
      })
    })
  }

  async #load() {
    const asking = ++this.#latest
    this._message = undefined
    this._found = undefined
    const query = new URLSearchParams({ page: this.#key, days: String(this._days) })
    if (this._culture) query.set('culture', this._culture)
    try {
      const found = await readPage(query)
      if (asking === this.#latest) this._found = found
    } catch (error) {
      if (asking === this.#latest) this._message = error.message
    }
  }

  #ask(change) {
    Object.assign(this, change)
    this._read = ''
    this.#load()
  }

  #head() {
    const found = this._found
    const cultures = found?.cultures ?? []
    return html`<div class="head">
      <uui-select
        label="Period"
        .options=${PERIODS.map((p) => ({
          name: p.name,
          value: String(p.days),
          selected: p.days === this._days,
        }))}
        @change=${(e) => this.#ask({ _days: Number(e.target.value) })}
      ></uui-select>
      ${
        cultures.length > 1
          ? html`<uui-select
              label="Language"
              .options=${[
                { name: 'All languages', value: '', selected: !this._culture },
                ...cultures.map((code) => ({
                  name: languageName(code),
                  value: code,
                  selected: code.toLowerCase() === this._culture.toLowerCase(),
                })),
              ]}
              @change=${(e) => this.#ask({ _culture: e.target.value })}
            ></uui-select>`
          : nothing
      }
      ${found?.askedAt ? html`<span class="source">${found.tool} · ${askedSays(found.askedAt)}</span>` : nothing}
    </div>`
  }

  #chart(figures) {
    const chart = chartOf(figures.days ?? [])
    return html`<div class="chart">
      <div class="axis" aria-hidden="true">
        <span>${chart.top.toLocaleString('en-GB')}</span><span>${chart.mid.toLocaleString('en-GB')}</span><span>0</span>
      </div>
      <div class="bars" role="img" aria-label=${chart.label} @mouseleave=${() => (this._read = '')}>
        ${chart.bars.map(
          (
            bar,
          ) => html`<div class="day" title=${bar.title} @mouseenter=${() => (this._read = bar.title)}>
            <span style=${`height: ${bar.height}%`}></span>
          </div>`,
        )}
      </div>
    </div>
    <div class="days" aria-hidden="true">
      <span>${chart.first}</span><span>${chart.middle}</span><span>${chart.last}</span>
    </div>`
  }

  #shares(name, shares) {
    if (!shares?.length) return nothing
    return html`<uui-box headline=${name}>
      ${sharesOf(shares).map(
        (share) => html`<div class="share">
          <div class="share-line">
            <span>${share.name}</span><span><b>${share.count}</b> <span class="alt">${share.percent}</span></span>
          </div>
          <div class="meter"><div style=${`width: ${share.width}%`}></div></div>
        </div>`,
      )}
    </uui-box>`
  }

  #addresses() {
    const addresses = this._found?.addresses ?? []
    if (addresses.length === 0) return nothing
    return html`<details>
      <summary>${addressesSays(addresses)}</summary>
      <ul>
        ${addresses.map(
          (a) => html`<li>
            ${addressSays(a, addresses)}
            ${a.until ? html`<span class="alt">${untilSays(a)}</span>` : nothing}
          </li>`,
        )}
      </ul>
    </details>`
  }

  #figures(figures) {
    const stats = statsOf(figures, this._days)
    return html`<uui-box>
        <div class="stats">
          ${stats.map(
            (s) => html`<div class="stat">
              <div class="name">${s.name}</div>
              <div><span class="value">${s.value}</span> <span class=${`change ${s.way}`}>${s.change}</span></div>
              <div class="alt">${s.before}</div>
            </div>`,
          )}
          <div class="read" aria-live="polite">${this._read}</div>
        </div>
        ${figures.days ? this.#chart(figures) : nothing}
      </uui-box>
      <div class="lists">
        ${this.#shares('Where visitors came from', figures.sources)}
        ${this.#shares('Devices', figures.devices)}
      </div>`
  }

  #body() {
    const found = this._found
    if (this._message) return html`<p class="problem" role="alert">${this._message}</p>`
    if (!found) return html`<uui-loader></uui-loader>`
    if (!found.published) return html`<p>This page has not been published.</p>`
    if (!found.reads) return html`<p>${needsSays(found)}</p>`
    const figures = found.figures
    if (!figures)
      return found.problem
        ? html`<p role="alert">${found.problem.message}</p>
            <uui-button look="secondary" label="Try again" @click=${() => this.#load()}></uui-button>`
        : html`<p>No views in the last ${this._days} days.</p>`
    const warning = found.problem
      ? html`<p class="warning" role="status">
          <uui-icon name="icon-alert"></uui-icon><span>${problemSays(found.problem, found.askedAt)}</span>
        </p>`
      : nothing
    const note = figures.note ? html`<p class="alt">${figures.note}</p>` : nothing
    if (figures.views === 0 && figures.before.views === 0)
      return html`${warning}<p>No views in the last ${this._days} days.</p>${note}`
    return html`${warning}${this.#figures(figures)}${note}${this.#addresses()}`
  }

  render() {
    return html`${this.#head()}${this.#body()}`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--uui-size-space-4);
      margin-bottom: var(--uui-size-space-5);
    }
    .source {
      margin-left: auto;
      color: var(--uui-color-text-alt);
    }
    .stats {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--uui-size-space-6);
      margin-bottom: var(--uui-size-space-5);
    }
    .name {
      font-weight: 700;
    }
    .value {
      font-size: var(--uui-type-h3-size);
      font-weight: 900;
      font-variant-numeric: tabular-nums;
    }
    .change {
      font-weight: 700;
    }
    .change.down {
      color: var(--uui-color-danger-standalone);
    }
    .alt {
      color: var(--uui-color-text-alt);
    }
    .read {
      margin-left: auto;
      min-height: 1.5em;
      font-weight: 700;
    }
    .chart {
      display: flex;
      gap: var(--uui-size-space-3);
      height: 14rem;
    }
    .axis {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: flex-end;
      color: var(--uui-color-text-alt);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .bars {
      flex: 1;
      display: flex;
      align-items: flex-end;
      gap: 2px;
      border-bottom: 1px solid var(--uui-color-border);
    }
    .day {
      flex: 1;
      height: 100%;
      display: flex;
      align-items: flex-end;
      justify-content: center;
    }
    .day span {
      display: block;
      width: 100%;
      max-width: 22px;
      border-radius: 4px 4px 0 0;
      background: var(--uui-color-interactive);
    }
    .day:hover span {
      background: var(--uui-color-interactive-emphasis);
    }
    .days {
      display: flex;
      justify-content: space-between;
      margin-left: 2.5rem;
      color: var(--uui-color-text-alt);
      font-size: 12px;
    }
    .lists {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
      gap: var(--uui-size-space-5);
      margin-top: var(--uui-size-space-5);
    }
    .share {
      padding: var(--uui-size-space-2) 0;
    }
    .share-line {
      display: flex;
      justify-content: space-between;
    }
    .meter {
      height: 6px;
      margin-top: var(--uui-size-space-1);
      border-radius: 3px;
      background: var(--uui-color-surface-alt);
    }
    .meter div {
      height: 6px;
      border-radius: 3px;
      background: var(--uui-color-interactive);
    }
    details {
      margin-top: var(--uui-size-space-5);
    }
    summary {
      cursor: pointer;
      font-weight: 700;
    }
    .warning {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-2);
    }
    .warning uui-icon {
      color: var(--uui-color-warning-standalone);
    }
    .problem {
      color: var(--uui-color-danger-standalone);
    }
  `
}

customElements.define('crombolo-analytics-tab', CromboloAnalyticsTabElement)

export { CromboloAnalyticsTabElement as element }
