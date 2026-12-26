/**
 * One of the custom tables (story 549) as rows: newest first, 50 a page, sorted by a
 * column's heading and filtered on one column. Personal details say they are hidden in each cell; a table the
 * live site shows only the count of says how many rows it holds. Nothing here changes a row.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { readData } from './data-client.js'
import {
  cell,
  filterable,
  nextSort,
  pageWords,
  ROWS_PAGE,
  rowsPath,
  rowsQuery,
  rowsWords,
} from './data-model.js'
import { tellProblem } from './live-reads.js'

const FILTER_AFTER_MS = 300

export class CromboloDataRowsElement extends UmbLitElement {
  static properties = {
    side: { type: String },
    owner: { attribute: false },
    table: { attribute: false },
    _page: { state: true },
    _skip: { state: true },
    _sort: { state: true },
    _filter: { state: true },
    _said: { state: true },
  }

  #reading = 0
  #filtering

  constructor() {
    super()
    this.side = 'here'
    this.#reset()
  }

  #reset() {
    this._page = undefined
    this._skip = 0
    this._sort = undefined
    this._filter = { column: '', value: '' }
    this._said = undefined
  }

  #shown

  willUpdate() {
    const key = this.owner && this.table ? `${this.owner.id}/${this.table.name}` : undefined
    if (key === this.#shown) return
    this.#shown = key
    this.#reset()
    this.#load()
  }

  async #load() {
    if (!this.owner || !this.table) return
    const reading = ++this.#reading
    this._said = undefined
    try {
      const page = await readData(
        this.side,
        rowsPath(this.owner.id, this.table.name),
        rowsQuery({ skip: this._skip, sort: this._sort, filter: this._filter }),
      )
      if (reading !== this.#reading) return
      this._page = page
      this._sort ??= page.sort
    } catch (problem) {
      if (reading !== this.#reading) return
      this._page ??= { total: 0, items: [], columns: this.table.columns, shows: this.table.shows }
      this._said = problem?.inPlace ? problem.title : 'These rows couldn’t be read'
      if (this.side === 'live' && !problem?.inPlace) tellProblem(this, problem)
    }
  }

  #sortBy(column) {
    if (column.hidden) return
    this._sort = nextSort(this._sort, column.name)
    this._skip = 0
    this.#load()
  }

  #filterBy(change) {
    this._filter = { ...this._filter, ...change }
    this._skip = 0
    clearTimeout(this.#filtering)
    this.#filtering = setTimeout(() => this.#load(), FILTER_AFTER_MS)
  }

  #turn(by) {
    this._skip = Math.max(0, this._skip + by)
    this.#load()
  }

  #filters(columns) {
    const usable = filterable(columns)
    if (usable.length === 0) return nothing
    const chosen = this._filter.column
    return html`<div class="filters">
      <uui-select
        label="Column"
        .options=${[
          { name: 'Filter by', value: '', selected: !chosen },
          ...usable.map((column) => ({
            name: column.name,
            value: column.name,
            selected: column.name === chosen,
          })),
        ]}
        @change=${(event) => this.#filterBy({ column: event.target.value })}
      ></uui-select>
      ${
        chosen
          ? html`<uui-input
              label="Value"
              placeholder="Value"
              .value=${this._filter.value}
              @input=${(event) => this.#filterBy({ value: event.target.value ?? '' })}
            ></uui-input>`
          : nothing
      }
    </div>`
  }

  #heading(column) {
    const sorted = this._sort?.column === column.name
    const dir = sorted ? (this._sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
    return html`<th aria-sort=${dir}>
      ${
        column.hidden
          ? html`<span>${column.name}</span>`
          : html`<button type="button" @click=${() => this.#sortBy(column)}>
              ${column.name}${sorted ? html`<span class="dir">${this._sort.dir === 'asc' ? '↑' : '↓'}</span>` : nothing}
            </button>`
      }
    </th>`
  }

  #rows(page) {
    const columns = page.columns ?? this.table.columns
    if (page.items.length === 0) return html`<p class="none">No rows</p>`
    return html`<div class="scroll">
      <table>
        <thead>
          <tr>${columns.map((column) => this.#heading(column))}</tr>
        </thead>
        <tbody>
          ${page.items.map(
            (row) => html`<tr>
              ${columns.map((column) => {
                const shown = cell(row[column.name], column)
                return html`<td class=${shown.hidden ? 'hidden' : ''}>${shown.text}</td>`
              })}
            </tr>`,
          )}
        </tbody>
      </table>
    </div>`
  }

  #paging(page) {
    if (page.total <= ROWS_PAGE && this._skip === 0) return nothing
    return html`<div class="paging">
      <span>${pageWords(this._skip, page.items.length, page.total)}</span>
      <uui-button
        look="secondary"
        label="Newer"
        ?disabled=${this._skip === 0}
        @click=${() => this.#turn(-ROWS_PAGE)}
      ></uui-button>
      <uui-button
        look="secondary"
        label="Older"
        ?disabled=${this._skip + ROWS_PAGE >= page.total}
        @click=${() => this.#turn(ROWS_PAGE)}
      ></uui-button>
    </div>`
  }

  render() {
    const page = this._page
    const headline = this.table?.name ?? ''
    if (!page)
      return html`<uui-box headline=${headline}><uui-loader-bar></uui-loader-bar></uui-box>`
    if (page.shows === 'count')
      return html`<uui-box headline=${headline}>
        <p class="count">${rowsWords(page.total)}</p>
        <p class="none">Only the number of rows is shown</p>
      </uui-box>`
    return html`<uui-box headline=${headline}>
      <span slot="header-actions" class="total">${rowsWords(page.total)}</span>
      ${this.#filters(page.columns ?? this.table.columns)}
      ${this._said ? html`<p role="alert">${this._said}</p>` : nothing}
      ${this.#rows(page)} ${this.#paging(page)}
    </uui-box>`
  }

  static styles = css`
    :host {
      display: block;
      padding: var(--uui-size-layout-1, 24px);
    }
    .total,
    .none {
      color: var(--uui-color-text-alt);
    }
    .count {
      font-size: var(--uui-type-h5-size);
      margin: 0 0 var(--uui-size-space-3);
    }
    .filters {
      display: flex;
      gap: var(--uui-size-space-3);
      margin-bottom: var(--uui-size-space-5);
    }
    .scroll {
      overflow-x: auto;
    }
    table {
      border-collapse: collapse;
      width: 100%;
      font-size: var(--uui-type-small-size);
    }
    th,
    td {
      text-align: left;
      padding: var(--uui-size-space-2) var(--uui-size-space-3);
      border-bottom: 1px solid var(--uui-color-divider);
      white-space: nowrap;
      max-width: 320px;
      overflow: hidden;
      text-overflow: ellipsis;
      vertical-align: top;
    }
    th button {
      font: inherit;
      font-weight: bold;
      color: inherit;
      background: none;
      border: 0;
      padding: 0;
      cursor: pointer;
    }
    .dir {
      margin-left: var(--uui-size-space-1);
    }
    td.hidden {
      color: var(--uui-color-text-alt);
      font-style: italic;
    }
    .paging {
      display: flex;
      align-items: center;
      gap: var(--uui-size-space-3);
      margin-top: var(--uui-size-space-5);
    }
    [role='alert'] {
      color: var(--uui-color-danger-standalone);
    }
  `
}

customElements.define('crombolo-data-rows', CromboloDataRowsElement)

export { CromboloDataRowsElement as element }
