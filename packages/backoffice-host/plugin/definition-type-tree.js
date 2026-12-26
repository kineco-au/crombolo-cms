/**
 * Story 525: Media types or Data types, a row of Components, or Member types, one of Members
 * (story 633), closed until
 * opened: the site's own by name, their folders on disk after them, then Built in, what
 * ships, which nothing moves into or out of. Its manifest's `of` says which row it is.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { url } from './tree-parts.js'
import {
  BUILT_IN,
  DEFINITION_ROWS,
  definitionRowTree,
  newRowItemHref,
  rowItemHref,
} from './type-tree-model.js'
import { CromboloTypesTreeElement } from './types-tree.js'

/** Built in's id among the open rows, where a folder's is its path. */
const SHIPPED = '#built-in'

export default class CromboloDefinitionTypeTreeElement extends CromboloTypesTreeElement {
  static properties = { manifest: { attribute: false } }

  get of() {
    return this.manifest?.meta?.of ?? 'data'
  }

  get entity() {
    return DEFINITION_ROWS[this.of].entity
  }

  get noun() {
    return DEFINITION_ROWS[this.of].noun
  }

  get heard() {
    return [...super.heard, 'entity-created']
  }

  listed({ rows }) {
    // A row shown as a page of its own starts open: Member types in Settings, with a live site.
    if (this.manifest?.meta?.open) this.opened.add('')
    return definitionRowTree(rows?.[this.of])
  }

  // Member types are changed with Members, the rest with Code (story 854).
  may({ rows }) {
    const editable = rows?.[this.of]?.editable
    return editable === undefined ? {} : { editable, creatable: editable }
  }

  openToAddress() {
    if (this._listed?.builtIns.some((item) => item.key === this.openedKey))
      for (const id of ['', SHIPPED]) this.opened.add(id)
    else super.openToAddress()
  }

  make(folder) {
    const to = newRowItemHref(this.of, folder, this.manifest?.meta?.editor)
    window.history.pushState(null, '', url(to))
  }

  hrefOf(item) {
    return rowItemHref(this.of, item.key, this.manifest?.meta?.editor)
  }

  lookOf({ icon }) {
    return { icon: icon || DEFINITION_ROWS[this.of].icon }
  }

  #shipped(builtIns) {
    if (builtIns.length === 0) return nothing
    return this.drawRow({
      id: SHIPPED,
      label: BUILT_IN,
      icon: 'icon-folder',
      choices: [],
      children: true,
      rows: () => this.drawItems(builtIns, () => []),
    })
  }

  render() {
    if (!this._listed) return nothing
    const { label, icon } = DEFINITION_ROWS[this.of]
    const { tree, builtIns, count } = this._listed
    return this.drawn(() =>
      this.drawFolder(tree, {
        label,
        icon,
        count,
        children: count + tree.folders.length > 0,
        rows: () => html`${this.drawContents(tree)}${this.#shipped(builtIns)}`,
      }),
    )
  }

  static styles = [
    super.styles,
    css`
      .problem {
        margin: var(--uui-size-space-2) var(--uui-size-space-4);
        padding: 0;
        font-size: inherit;
        line-height: inherit;
      }
    `,
  ]
}

if (!customElements.get('crombolo-definition-type-tree'))
  customElements.define('crombolo-definition-type-tree', CromboloDefinitionTypeTreeElement)
