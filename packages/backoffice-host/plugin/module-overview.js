/**
 * What a row of Components whose modules are server code opens: Actions (story 713), Routes
 * (story 767) and Middleware (story 770). The list of what the site has, under the row's header,
 * or the editor of the module, or the new one, the address names. A row says what it is in `row`,
 * draws its own list in `rows(items)`, and a button after *New* in `headerButton()` where it has one.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { howMainStands } from './main-read-only.js'
import { url } from './module-editor.js'
import { WORKSPACE_CHOSEN } from './workspace-contract.js'

/**
 * What makes an overview one row's: `label`, `icon` and `making`, what its button says; `editor`,
 * drawn for a module or a new one; `changed`, the event told on `window` once something is; `at`,
 * its `moduleRow`; `files`, its `moduleFiles`; `items(list)`, `count(n)` counting them and
 * `readOnlyWords(because)`; and `tag(list)`, drawn after the count where a row has it.
 */
export class CromboloModuleOverviewElement extends UmbLitElement {
  static properties = {
    _list: { state: true },
    _opened: { state: true },
    /** How the list stands in Main (story 1114). */
    _main: { state: true },
  }

  #reloads = ['crombolo:definitions-changed', this.row.changed, WORKSPACE_CHOSEN]

  load = async () => {
    const [list, main] = await Promise.all([this.row.files.list(), howMainStands()])
    this._main = main
    if (list.ok) this._list = list
  }

  #follow = () => {
    this._opened = this.row.at.openedAt(location.pathname, location.search)?.kind ?? this._opened
  }

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    this.load()
    for (const event of this.#reloads) window.addEventListener(event, this.load)
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    for (const event of this.#reloads) window.removeEventListener(event, this.load)
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
  }

  render() {
    const { row } = this
    if (this._opened === 'module' || this._opened === 'new') return row.editor
    if (!this._list) return html`<div class="list"><uui-loader></uui-loader></div>`
    const items = row.items(this._list)
    const words = row.readOnlyWords(this._list.readOnlyBecause)
    return html`<div class="list">
      <header>
        <uui-icon name=${row.icon}></uui-icon>
        <h1>${row.label}</h1>
        <uui-tag look="secondary">${row.count(items.length)}</uui-tag>
        ${row.tag?.(this._list) ?? nothing}
        <span class="space"></span>
        ${
          this._list.editable
            ? html`<uui-button
                class="create"
                color="default"
                look="outline"
                label=${row.making}
                @click=${() => window.history.pushState(null, '', url(row.at.newHref()))}
              ></uui-button>`
            : nothing
        }
        ${this._list.editable ? (this.headerButton?.() ?? nothing) : nothing}
      </header>
      ${words ? html`<uui-box class="read-only"><p role="status">${words}</p></uui-box>` : nothing}
      ${this.rows(items)}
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
    .space {
      flex: 1;
    }
    .read-only {
      margin-bottom: var(--uui-size-space-5);
    }
    a {
      color: var(--uui-color-interactive-emphasis);
    }
  `
}

/** The table an overview lists its items in. */
export const tableStyles = css`
  uui-table {
    border: 1px solid var(--uui-color-border);
    border-radius: var(--uui-border-radius);
    overflow: hidden;
  }
  uui-table-head-cell {
    background: var(--uui-box-header-background, var(--uui-color-surface));
    color: var(--uui-box-header-color, var(--uui-color-text));
  }
  uui-table-cell {
    vertical-align: top;
    overflow-wrap: anywhere;
  }
`
