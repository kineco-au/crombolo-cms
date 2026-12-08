/**
 * The Data section (story 549): the site's own tables and its extensions', grouped by owner and
 * by who writes them, beside the table the address names, as rows. This side reads this site;
 * the live side reads the live site through it, in the frame every live section shares
 * (`live-frame.js`). Read only on both. Drawn in place of `umb-section-default` by the
 * section's `sectionLayout`.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { readData } from './data-client.js'
import { groupTables, rowsWords, tableAt, tablePath } from './data-model.js'
import { tellProblem } from './live-reads.js'
import { SPLIT_STYLES, savedPosition, savePosition } from './section-split.js'
import { backOfficeBase, below, currentSide } from './sides.js'
import './data-rows.js'
import './live-frame.js'

const href = (path) => new URL(path, document.baseURI).pathname

export class CromboloDataSectionElement extends UmbLitElement {
  static properties = {
    manifest: { attribute: false },
    _side: { state: true },
    _at: { state: true },
    _owners: { state: true },
    _failed: { state: true },
  }

  #follow = () => {
    this._side = currentSide()
    this._at = tableAt(this._side, below(location.pathname, backOfficeBase()))
  }

  connectedCallback() {
    super.connectedCallback()
    this.#follow()
    window.addEventListener('changestate', this.#follow)
    window.addEventListener('popstate', this.#follow)
    window.addEventListener('navigationend', this.#follow)
    this.#load()
  }

  disconnectedCallback() {
    window.removeEventListener('changestate', this.#follow)
    window.removeEventListener('popstate', this.#follow)
    window.removeEventListener('navigationend', this.#follow)
    super.disconnectedCallback()
  }

  async #load() {
    this._failed = false
    this._owners = undefined
    try {
      this._owners = (await readData(this._side, 'tables')).owners ?? []
    } catch (problem) {
      this._owners = []
      this._failed = true
      if (this._side === 'live') tellProblem(this, problem)
    }
  }

  #table() {
    const at = this._at
    if (!at || !this._owners) return undefined
    const owner = this._owners.find((candidate) => candidate.id === at.owner)
    const table = owner?.tables.find((candidate) => candidate.name === at.table)
    return owner && table ? { owner, table } : undefined
  }

  #list() {
    if (!this._owners) return html`<uui-loader-bar></uui-loader-bar>`
    if (this._failed)
      return html`<p>The tables couldn’t be read</p>
        <uui-button look="secondary" label="Try again" @click=${() => this.#load()}></uui-button>`
    if (this._owners.length === 0) return html`<p>No tables</p>`
    return groupTables(this._owners).map(
      (owner) => html`<h3>${owner.name}</h3>
        ${owner.groups.map(
          (group) => html`<h4>${group.label}</h4>
            <uui-menu-item-list>
              ${group.tables.map(
                (table) => html`<uui-menu-item
                  label=${table.name}
                  href=${href(tablePath(this._side, owner.id, table.name))}
                  ?active=${this._at?.owner === owner.id && this._at?.table === table.name}
                >
                  <umb-icon slot="icon" name="icon-grid"></umb-icon>
                  <span slot="label" class="name"
                    >${table.name}<span class="count">${rowsWords(table.total)}</span></span
                  >
                </uui-menu-item>`,
              )}
            </uui-menu-item-list>`,
        )}`,
    )
  }

  #main() {
    const found = this.#table()
    if (found)
      return html`<crombolo-data-rows
        .side=${this._side}
        .owner=${found.owner}
        .table=${found.table}
      ></crombolo-data-rows>`
    return html`<div class="empty">
      ${this._owners && !this._failed && this._owners.length > 0 ? html`<p>Choose a table</p>` : nothing}
    </div>`
  }

  #split() {
    return html`<umb-split-panel
      lock="start"
      snap="300px"
      .position=${savedPosition() ?? 'var(--umb-split-panel-initial-position)'}
      @position-changed=${savePosition}
    >
      <umb-section-sidebar slot="start"><div class="list">${this.#list()}</div></umb-section-sidebar>
      <umb-section-main slot="end">${this.#main()}</umb-section-main>
    </umb-split-panel>`
  }

  render() {
    if (this._side !== 'live') return this.#split()
    return html`<crombolo-live-frame bare><div slot="main" class="frame">${this.#split()}</div></crombolo-live-frame>`
  }

  static styles = [
    SPLIT_STYLES,
    css`
      :host,
      crombolo-live-frame,
      .frame {
        flex: 1 1 auto;
        height: 100%;
        display: flex;
      }
      umb-split-panel {
        flex: 1 1 auto;
      }
      .list {
        padding: var(--uui-size-space-4) 0;
      }
      h3,
      h4,
      .list > p {
        margin: var(--uui-size-space-4) var(--uui-size-space-5) var(--uui-size-space-2);
      }
      h3 {
        font-size: var(--uui-type-default-size);
      }
      h4 {
        font-size: var(--uui-type-small-size);
        font-weight: normal;
        color: var(--uui-color-text-alt);
      }
      .list > uui-button {
        margin: 0 var(--uui-size-space-5);
      }
      .name {
        display: flex;
        justify-content: space-between;
        gap: var(--uui-size-space-3);
        width: 100%;
      }
      .count {
        color: var(--uui-color-text-alt);
        font-size: var(--uui-type-small-size);
      }
      .empty {
        padding: var(--uui-size-layout-1);
        color: var(--uui-color-text-alt);
      }
    `,
  ]
}

customElements.define('crombolo-data-section', CromboloDataSectionElement)

export default CromboloDataSectionElement
export { CromboloDataSectionElement as element }
