/**
 * Insights, Top pages (story 602): the most viewed pages for a period, each linking to its
 * Analytics tab, leaving out pages the person may not open. Addresses that are no page are
 * listed to whoever starts at the top of the site. With several websites, one can be chosen.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { pageAnalyticsHref, readTop } from './analytics-client.js'
import { changeSays, changeWay, count, needsSays, PERIODS, problemSays } from './analytics-model.js'

export default class CromboloTopPagesElement extends UmbLitElement {
  static properties = {
    _days: { state: true },
    _website: { state: true },
    _websites: { state: true },
    _found: { state: true },
    _message: { state: true },
  }

  #latest = 0

  constructor() {
    super()
    this._days = 30
    this._website = ''
    this._websites = []
  }

  connectedCallback() {
    super.connectedCallback()
    this.#load()
  }

  async #load() {
    const asking = ++this.#latest
    this._found = undefined
    this._message = undefined
    try {
      const found = await readTop(
        new URLSearchParams({
          days: String(this._days),
          ...(this._website ? { website: this._website } : {}),
        }),
      )
      if (asking !== this.#latest) return
      this._found = found
      this._websites = found.websites ?? []
    } catch (error) {
      if (asking === this.#latest) this._message = error.message
    }
  }

  #figures(row) {
    return html`<uui-table-cell class="number">${count(row.views)}</uui-table-cell>
      <uui-table-cell class=${`number ${changeWay(row.views, row.viewsBefore)}`}
        >${changeSays(row.views, row.viewsBefore)}</uui-table-cell
      >
      <uui-table-cell class="number">${count(row.visitors)}</uui-table-cell>`
  }

  #table(label, first, rows, cell) {
    return html`<uui-box headline=${label}>
      <uui-table aria-label=${label}>
        <uui-table-head>
          <uui-table-head-cell>${first}</uui-table-head-cell>
          <uui-table-head-cell class="number">Views</uui-table-head-cell>
          <uui-table-head-cell class="number">Change</uui-table-head-cell>
          <uui-table-head-cell class="number">Visitors</uui-table-head-cell>
        </uui-table-head>
        ${rows.map((row) => html`<uui-table-row>${cell(row)}${this.#figures(row)}</uui-table-row>`)}
      </uui-table>
    </uui-box>`
  }

  #body() {
    if (this._message) return html`<p class="problem" role="alert">${this._message}</p>`
    const found = this._found
    if (!found) return html`<uui-loader></uui-loader>`
    if (!found.reads) return html`<p>${needsSays(found)}</p>`
    const warning = found.problem
      ? html`<p class="warning" role="status">
          <uui-icon name="icon-alert"></uui-icon><span>${problemSays(found.problem, found.askedAt)}</span>
        </p>`
      : nothing
    const others = found.others ?? []
    if (found.pages.length === 0 && others.length === 0)
      return html`${warning}<p>No views in the last ${this._days} days.</p>`
    return html`${warning}
      ${
        found.pages.length
          ? this.#table(
              'Pages',
              'Page',
              found.pages,
              (row) => html`<uui-table-cell>
                <a href=${pageAnalyticsHref(row.key, row.culture)}>${row.name}</a>
                <div class="path">${row.path}</div>
              </uui-table-cell>`,
            )
          : nothing
      }
      ${
        others.length
          ? this.#table(
              'Other addresses',
              'Address',
              others,
              (row) => html`<uui-table-cell>${row.path}</uui-table-cell>`,
            )
          : nothing
      }`
  }

  render() {
    return html`<div class="head">
        <h1>Top pages</h1>
        ${
          this._websites.length > 1
            ? html`<uui-select
                label="Website"
                .options=${[
                  { name: 'All websites', value: '', selected: !this._website },
                  ...this._websites.map((w) => ({
                    name: w.hosts?.[0] ?? w.name,
                    value: w.key,
                    selected: w.key === this._website,
                  })),
                ]}
                @change=${(e) => {
                  this._website = e.target.value
                  this.#load()
                }}
              ></uui-select>`
            : nothing
        }
        <uui-select
          label="Period"
          .options=${PERIODS.map((p) => ({
            name: p.name,
            value: String(p.days),
            selected: p.days === this._days,
          }))}
          @change=${(e) => {
            this._days = Number(e.target.value)
            this.#load()
          }}
        ></uui-select>
      </div>
      ${this.#body()}`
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
    h1 {
      margin: 0 auto 0 0;
      font-size: var(--uui-type-h3-size);
    }
    uui-box + uui-box {
      margin-top: var(--uui-size-space-5);
    }
    a {
      font-weight: 700;
      color: var(--uui-color-interactive);
    }
    .path {
      color: var(--uui-color-text-alt);
    }
    .number {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .down {
      color: var(--uui-color-danger-standalone);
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

customElements.define('crombolo-top-pages', CromboloTopPagesElement)

export { CromboloTopPagesElement as element }
