/**
 * One form's entries as a table (story 744): the answers the server gives as its columns, the
 * state and when each came. Says `crombolo-open`, with the item's id, when a row is chosen.
 * docs/forms.md, "Entries in the Inbox".
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { answerSays, receivedSays } from './form-entries-words.js'
import { itemId, stateTag } from './inbox-model.js'

export class CromboloInboxEntriesTableElement extends UmbLitElement {
  static properties = {
    items: { attribute: false },
    columns: { attribute: false },
    label: { type: String },
    /** The address that opens an item, by its id. */
    hrefOf: { attribute: false },
  }

  /** Moves to an item's row, as it was before it was opened. */
  focusRow(id) {
    const at = this.items.findIndex((item) => itemId(item) === id)
    this.renderRoot.querySelectorAll('tbody a')[Math.max(0, at)]?.focus()
  }

  #open(event, id) {
    // A link opened in a tab of its own is left to the browser.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    this.dispatchEvent(new CustomEvent('crombolo-open', { detail: id }))
  }

  #link(id, text) {
    return html`<a href=${this.hrefOf(id)}>${text}</a>`
  }

  #answer(item, column) {
    const value = item.values?.find((each) => each.fieldAlias === column.field)
    if (value?.redacted) return html`<em>Withheld</em>`
    return (value && answerSays({ ...value, shows: column.shows }, { short: true })) || ''
  }

  #row(item) {
    const id = itemId(item)
    const tag = stateTag(item)
    const [first, ...rest] = this.columns
    const received = receivedSays(item.at)
    const cell = (column) =>
      html`<td class=${column.shows === 'number' ? 'number' : ''}>${this.#answer(item, column)}</td>`
    return html`<tr @click=${(event) => this.#open(event, id)}>
      ${
        first
          ? html`<th scope="row" class=${first.shows === 'number' ? 'number' : ''}>
              ${this.#link(id, this.#answer(item, first) || html`<em>Not answered</em>`)}
            </th>`
          : nothing
      }
      ${rest.map(cell)}
      <td>
        ${tag ? html`<uui-tag color=${tag[0]} look="secondary">${tag[1]}</uui-tag>` : nothing}
        ${item.failed ? html`<uui-tag color="danger" look="secondary">Failed</uui-tag>` : nothing}
        ${item.spam ? html`<uui-tag color="danger" look="secondary">Spam</uui-tag>` : nothing}
      </td>
      <td class="received" title=${new Date(item.at).toLocaleString()}>
        ${first ? received : this.#link(id, received)}
      </td>
    </tr>`
  }

  render() {
    return html`<div id="scroll">
      <table aria-label=${this.label}>
        <thead>
          <tr>
            ${this.columns.map(
              (column) => html`<th
                scope="col"
                class=${column.shows === 'number' ? 'number' : ''}
                title=${column.label}>
                ${column.label}
              </th>`,
            )}
            <th scope="col" class="state">State</th>
            <th scope="col" class="received">Received</th>
          </tr>
        </thead>
        <tbody>
          ${this.items.map((item) => this.#row(item))}
        </tbody>
      </table>
    </div>`
  }

  static styles = css`
    :host {
      display: block;
    }
    #scroll {
      overflow-x: auto;
      background: var(--uui-color-surface);
      border: 1px solid var(--uui-color-border);
      border-radius: var(--uui-border-radius);
    }
    table {
      width: 100%;
      min-width: 720px;
      table-layout: fixed;
      border-collapse: separate;
      border-spacing: 0;
    }
    th,
    td {
      padding: 13px var(--uui-size-space-5);
      border-bottom: 1px solid var(--uui-color-divider-standalone);
      overflow: hidden;
      text-align: left;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    thead th {
      padding-block: 12px;
      border: 0;
      background: var(--crombolo-card-header-background, var(--uui-color-surface-alt));
      color: var(--crombolo-card-header-text, var(--uui-color-text));
      font-size: var(--uui-type-small-size);
      font-weight: 700;
    }
    tbody tr {
      cursor: pointer;
    }
    tbody tr:hover {
      background: var(--uui-color-surface-emphasis);
    }
    tbody tr:last-child > * {
      border-bottom: 0;
    }
    .number {
      text-align: right;
    }
    .state {
      width: 18%;
    }
    thead .received {
      width: 17%;
    }
    td.received,
    em {
      color: var(--uui-color-text-alt);
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
    a:focus-visible {
      outline: 2px solid var(--uui-color-focus);
      outline-offset: 2px;
    }
  `
}

customElements.define('crombolo-inbox-entries-table', CromboloInboxEntriesTableElement)
