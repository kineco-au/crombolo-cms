/**
 * Story 522: Content types, or a folder of it, chosen in the tree lists its types in the
 * main area: name, kind and folder, in the tree's order. Choosing one opens it.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { UmbTextStyles } from '@umbraco-cms/backoffice/style'
import {
  contentTypeTree,
  folderInHref,
  folderNode,
  kindOfType,
  typeHref,
  typesIn,
} from './type-tree-model.js'
import { listTypes } from './types-client.js'

const url = (path) => new URL(path, document.baseURI).pathname

export class CromboloTypeListElement extends UmbLitElement {
  static properties = { _types: { state: true } }

  #moved = () => this.requestUpdate()

  connectedCallback() {
    super.connectedCallback()
    window.addEventListener('changestate', this.#moved)
    window.addEventListener('popstate', this.#moved)
    listTypes().then(({ kinds }) => {
      this._types = contentTypeTree(kinds)
    })
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    window.removeEventListener('changestate', this.#moved)
    window.removeEventListener('popstate', this.#moved)
  }

  render() {
    if (!this._types) return html`<uui-loader></uui-loader>`
    const folder = folderInHref(location.pathname) ?? ''
    const node = folderNode(this._types.tree, folder)
    if (!node) return nothing
    const rows = typesIn(node)
    return html`<uui-box headline=${node.name || 'Content types'}>
      <uui-table aria-label=${node.name || 'Content types'}>
        <uui-table-head>
          <uui-table-head-cell>Name</uui-table-head-cell>
          <uui-table-head-cell>Kind</uui-table-head-cell>
          <uui-table-head-cell>Folder</uui-table-head-cell>
        </uui-table-head>
        ${rows.map((item) => {
          const kind = kindOfType(item.kind)
          return html`<uui-table-row>
            <uui-table-cell
              ><a href=${url(typeHref(item.key))}>${item.name}</a></uui-table-cell
            >
            <uui-table-cell class="kind"
              ><umb-icon name=${kind.icon}></umb-icon>${kind.word}</uui-table-cell
            >
            <uui-table-cell>${item.folder}</uui-table-cell>
          </uui-table-row>`
        })}
      </uui-table>
    </uui-box>`
  }

  static styles = [
    UmbTextStyles,
    css`
      :host {
        display: block;
        padding: var(--uui-size-layout-1);
      }
      a {
        color: inherit;
        font-weight: 700;
      }
      .kind umb-icon {
        margin-right: var(--uui-size-space-2);
        vertical-align: middle;
      }
    `,
  ]
}

customElements.define('crombolo-type-list', CromboloTypeListElement)
